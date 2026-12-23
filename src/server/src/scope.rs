//! Whose data a call works on.

use chrono::{DateTime, Utc};
use serde_json::Value;
use sqlx::Postgres;
use sqlx::pool::PoolConnection;
use uuid::Uuid;

use crate::clock::{Clock, Zone};
use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::Res;
use crate::shared::settings::read_settings;

/// Every service that touches a personal table takes the connection and a scope: each read, update and delete has
/// `user_id = $n` with `scope.user_id`, and each insert sets it. The clock is in the user's own time zone. In a
/// handler, take `scope: Scope` as an argument.
#[derive(Clone, Copy, Debug)]
pub struct Scope {
    pub user_id: Uuid,
    pub clock: Clock,
}

impl Scope {
    /// `time_zone` is the user's own zone, None for the app's.
    pub fn new(app_clock: Clock, user_id: Uuid, time_zone: Option<&str>) -> Scope {
        let clock = time_zone.and_then(Zone::parse).map_or(app_clock, |zone| app_clock.zoned(zone));
        Scope { user_id, clock }
    }

    pub fn today(&self) -> String {
        self.clock.today()
    }

    pub fn now(&self) -> DateTime<Utc> {
        self.clock.now()
    }
}

/// The scope of every user who is not turned off, oldest first, each in their own time zone.
pub async fn active_scopes(conn: &mut Conn, app_clock: Clock) -> Res<Vec<Scope>> {
    let rows: Vec<(Uuid, Option<Value>)> = sqlx::query_as(
        "select u.id, s.data from users u left join user_settings s on s.user_id = u.id
         where u.disabled_at is null order by u.created_at",
    )
    .fetch_all(conn)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(id, data)| Scope::new(app_clock, id, read_settings(data.as_ref()).time_zone.as_deref()))
        .collect())
}

/// Runs `work` for each active user, one at a time, each on its own connection. One user's failure is logged and the
/// others still run. `work` is `|mut conn, scope| async move { … }`: an async closure's future is not known to be
/// `Send`, which a job needs.
pub async fn for_each_user<F: Future<Output = Res<()>>>(
    deps: &Deps,
    label: &str,
    work: impl Fn(PoolConnection<Postgres>, Scope) -> F,
) -> Res<()> {
    let scopes = active_scopes(&mut *deps.db.acquire().await?, deps.clock).await?;
    for_each_scope(scopes, label, || deps.db.acquire(), work).await;
    Ok(())
}

async fn for_each_scope<C, G, F>(scopes: Vec<Scope>, label: &str, connect: impl Fn() -> G, work: impl Fn(C, Scope) -> F)
where
    G: Future<Output = Result<C, sqlx::Error>>,
    F: Future<Output = Res<()>>,
{
    for scope in scopes {
        let done = match connect().await {
            Ok(conn) => work(conn, scope).await,
            Err(error) => Err(error.into()),
        };
        if let Err(error) = done {
            eprintln!("[jobs] {label} failed for user {}: {error}", scope.user_id);
        }
    }
}

#[cfg(test)]
mod tests {
    use std::cell::{Cell, RefCell};

    use super::*;

    #[tokio::test]
    async fn a_lost_connection_or_a_failure_costs_only_that_user() {
        let clock = Clock::system(Zone::parse("Asia/Baku").unwrap());
        let scopes: Vec<Scope> = (0..4).map(|_| Scope::new(clock, Uuid::new_v4(), None)).collect();
        let (tries, seen) = (Cell::new(0), RefCell::new(vec![]));
        let connect = || {
            tries.set(tries.get() + 1);
            let lost = tries.get() == 2;
            async move { if lost { Err(sqlx::Error::PoolTimedOut) } else { Ok(()) } }
        };
        let work = |(), scope: Scope| {
            seen.borrow_mut().push(scope.user_id);
            let failed = scope.user_id == scopes[0].user_id;
            async move { if failed { Err(crate::errors::ApiError::other("no")) } else { Ok(()) } }
        };
        for_each_scope(scopes.clone(), "test", connect, work).await;
        assert_eq!(*seen.borrow(), [scopes[0].user_id, scopes[2].user_id, scopes[3].user_id]);
    }
}
