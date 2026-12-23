//! Bills, each month's stored list of them, spending limits and analytics.

mod analytics;
mod bills;
mod charts;
mod limits;
mod lists;
mod months;
mod pace;
mod schemas;
mod tiles;

use axum::Router;
use axum::routing::get;
use futures::FutureExt;

use super::{JobSpec, ServerModule};
use crate::deps::Deps;
use crate::errors::Res;
use crate::lists::EnsureMode;
use crate::scope::for_each_user;
use crate::shared::dates::month_of;

pub const MODULE: ServerModule =
    ServerModule { router: Some(router), jobs: JOBS, tiles: tiles::TILES, ..ServerModule::new("expenses") };

/// Mounted at /api/expenses; owns /bills/..., /months/..., /month-bills/... and /analytics.
fn router() -> Router<Deps> {
    bills::router().merge(months::router()).route("/analytics", get(analytics::read))
}

/// Stores each user's current month list from their bills, by their own clock: every 15 minutes, so a new month is
/// filled within 15 minutes of that user's midnight on the 1st, and at start. Repeating it stores nothing new.
const JOBS: &[JobSpec] = &[JobSpec {
    name: "ensure this month",
    cron: "*/15 * * * *",
    run: |deps| ensure_this_month(deps).boxed(),
    at_start: Some(|deps| ensure_this_month(deps).boxed()),
}];

async fn ensure_this_month(deps: Deps) -> Res<()> {
    for_each_user(&deps, "expenses/ensure this month", |mut conn, scope| async move {
        let today = scope.today();
        lists::ensure_month(&mut conn, scope, month_of(&today), &today, EnsureMode::Read).await?;
        Ok(())
    })
    .await
}
