//! Crypto futures results day by day: a journal in USD, apart from the accounts and net worth.

mod assistant;
mod balance;
mod images;
mod plan;
mod review;
mod routes;
mod schemas;
mod screenshot;
mod setups;
mod stats;
mod tiles;
mod trades;

use super::{JobSpec, ServerModule};
use crate::deps::Deps;
use crate::errors::Res;
use crate::scope::for_each_user;

pub const MODULE: ServerModule = ServerModule {
    router: Some(routes::router),
    jobs: &[CLEAR_IMAGES],
    tiles: &[tiles::MONTH],
    ..ServerModule::new("trading")
};

/// Deletes the image files nothing uses any more, for when the storage could not be reached at the time.
const CLEAR_IMAGES: JobSpec =
    JobSpec { name: "clear images", cron: "40 * * * *", run: |deps| Box::pin(clear_images(deps)), at_start: None };

async fn clear_images(deps: Deps) -> Res<()> {
    for_each_user(&deps, "trading/clear images", |mut conn, scope| {
        let deps = deps.clone();
        async move { images::clear_unused(&deps, &mut conn, scope, &[]).await }
    })
    .await
}
