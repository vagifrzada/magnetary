//! The rates sync and the daily net worth snapshots.

use futures::FutureExt;
use tokio::sync::OnceCell;

use super::fx::ratebook::RateBook;
use super::fx::{load_rate_book, sync_rates};
use super::networth::{has_snapshot, take_snapshot};
use crate::deps::Deps;
use crate::errors::Res;
use crate::modules::JobSpec;
use crate::scope::for_each_user;

/// The rates sync runs at 10:15 and once at start when today has no rate row. The retry covers a first run that started
/// offline: every 5 minutes it syncs while no rate row exists at all, and is a cheap no-op once one does. The net worth
/// snapshot checks every 5 minutes which users' own clocks have reached 23:55 without a snapshot for their today, and
/// runs for every user once at start.
pub const JOBS: &[JobSpec] = &[
    JobSpec {
        name: "rates sync",
        cron: "15 10 * * *",
        run: |deps| sync_todays_rates(deps).boxed(),
        at_start: Some(|deps| {
            async move {
                let today = deps.clock.today();
                if has_rates(&deps, Some(&today)).await? { Ok(()) } else { sync_todays_rates(deps).await }
            }
            .boxed()
        }),
    },
    JobSpec {
        name: "rates retry",
        cron: "*/5 * * * *",
        run: |deps| {
            async move { if has_rates(&deps, None).await? { Ok(()) } else { sync_todays_rates(deps).await } }.boxed()
        },
        at_start: None,
    },
    JobSpec {
        name: "snapshot",
        cron: "*/5 * * * *",
        run: |deps| snapshot_due(deps).boxed(),
        at_start: Some(|deps| snapshot_today(deps).boxed()),
    },
];

async fn sync_todays_rates(deps: Deps) -> Res<()> {
    let today = deps.clock.today();
    let (date, source) = sync_rates(&deps, &today).await?;
    println!("[jobs] rates for {today} synced from {source} (bulletin of {date})");
    Ok(())
}

/// Whether a rate row exists for `date`, or for any date when none is given.
async fn has_rates(deps: &Deps, date: Option<&str>) -> Res<bool> {
    Ok(sqlx::query_scalar("select exists (select 1 from fx_rates where $1::date is null or date = $1::date)")
        .bind(date)
        .fetch_one(&mut *deps.db.acquire().await?)
        .await?)
}

async fn snapshot_today(deps: Deps) -> Res<()> {
    let rates = &load_rate_book(&mut *deps.db.acquire().await?).await?;
    for_each_user(&deps, "money/snapshot", |mut conn, scope| async move {
        take_snapshot(&mut conn, scope, rates, &scope.today()).await
    })
    .await
}

const SNAPSHOT_FROM_MINUTE: u32 = 23 * 60 + 55;

/// Snapshots the users whose own clock has reached 23:55 and who have none for their today yet.
async fn snapshot_due(deps: Deps) -> Res<()> {
    let loaded: &OnceCell<RateBook> = &OnceCell::new();
    for_each_user(&deps, "money/snapshot", |mut conn, scope| async move {
        if scope.clock.minute_of_day() < SNAPSHOT_FROM_MINUTE {
            return Ok(());
        }
        let date = scope.today();
        if has_snapshot(&mut conn, scope, &date).await? {
            return Ok(());
        }
        let rates = loaded.get_or_try_init(|| load_rate_book(&mut conn)).await?;
        take_snapshot(&mut conn, scope, rates, &date).await
    })
    .await
}
