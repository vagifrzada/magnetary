//! The to-dos and the note of each day, the templates that fill them, and the stats.

mod day_view;
mod days;
mod fill;
mod lists;
mod routes;
mod schemas;
mod stats;
mod stats_input;
mod sub_items;
mod templates;
mod tiles;

use futures::FutureExt;

use super::{JobSpec, ServerModule};
use crate::deps::Deps;
use crate::errors::Res;
use crate::lists::EnsureMode;
use crate::scope::for_each_user;

pub const MODULE: ServerModule = ServerModule {
    router: Some(routes::router),
    jobs: &[ENSURE_TODAY],
    tiles: tiles::TILES,
    ..ServerModule::new("checklist")
};

/// Stores each user's current day from their templates, by their own clock: every 15 minutes, so a new day is filled
/// within 15 minutes of that user's midnight wherever they are, and at start. Repeating it is a read that stores
/// nothing new.
const ENSURE_TODAY: JobSpec = JobSpec {
    name: "ensure today",
    cron: "*/15 * * * *",
    run: |deps| ensure_today(deps).boxed(),
    at_start: Some(|deps| ensure_today(deps).boxed()),
};

async fn ensure_today(deps: Deps) -> Res<()> {
    for_each_user(&deps, "checklist/ensure today", |mut conn, scope| async move {
        let today = scope.today();
        lists::ensure_day(&mut conn, scope, &today, &today, EnsureMode::Read).await?;
        Ok(())
    })
    .await
}
