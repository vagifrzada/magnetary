//! Crypto wallets: read from the chains by their public address, never with a key. A wallet is an account of type
//! `wallet`; token amounts are raw integer strings plus decimals.

mod chain;
mod evm;
mod http;
mod insights;
mod prices;
pub mod probe;
pub mod public;
mod queue;
mod roi;
mod routes;
pub mod runtime;
mod service;
mod solana;
mod sync;
mod types;
mod units;

use futures::FutureExt;
use serde_json::{Value, json};

use self::service::{Display, crypto_total_minor, wallet_views};
use super::{JobSpec, ServerModule, TileContext, TileProvider};
use crate::deps::Deps;
use crate::errors::Res;

pub const MODULE: ServerModule = ServerModule {
    router: Some(routes::router),
    // A restart can leave chains in `queued` or `syncing`, and nothing else would settle them.
    on_boot: Some(|deps, jobs_enabled| {
        async move { sync::settle_chains_at_boot(&deps.db, jobs_enabled).await }.boxed()
    }),
    jobs: &[
        // At start it queues the wallets that did not finish before the last restart.
        JobSpec {
            name: "wallet sync",
            cron: "0 */6 * * *",
            run: |deps| async move { queue_all(&deps, sync::active_wallets(&deps.db).await?) }.boxed(),
            at_start: Some(|deps| async move { queue_all(&deps, sync::unfinished_wallets(&deps.db).await?) }.boxed()),
        },
        JobSpec {
            name: "price refresh",
            cron: "7 * * * *",
            run: |deps| async move { sync::refresh_prices(&deps.db, &deps.crypto.prices).await }.boxed(),
            at_start: None,
        },
    ],
    tiles: &[TileProvider { id: "crypto-wallets", load: |deps, ctx| wallets_tile(deps, ctx).boxed() }],
    ..ServerModule::new("crypto")
};

fn queue_all(deps: &Deps, wallets: impl IntoIterator<Item = uuid::Uuid>) -> Res<()> {
    wallets.into_iter().for_each(|wallet| deps.crypto.queue.enqueue(wallet));
    Ok(())
}

/// The active wallets' total value and each one's return, in the display currency at today's rate. The total is the
/// summed USD converted once, as on the net worth tile, so the two agree to the cent.
async fn wallets_tile(deps: Deps, ctx: TileContext) -> Res<Value> {
    let mut conn = deps.db.acquire().await?;
    let display = Display::new(ctx.rates(&mut conn).await?, ctx.scope, ctx.currency);
    let wallets = wallet_views(&mut conn, ctx.scope, &display, false).await?;
    let wallets: Vec<Value> = wallets
        .iter()
        .map(|wallet| json!({ "id": wallet.id, "label": wallet.label, "roiPct": wallet.roi.roi_pct }))
        .collect();
    let total = crypto_total_minor(&mut conn, ctx.scope, &display).await?;
    Ok(json!({ "totalMinor": total, "wallets": wallets }))
}
