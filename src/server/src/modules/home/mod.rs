//! Home: every module's tile in one answer, and the clock tile.

use std::sync::{Arc, LazyLock};
use std::time::Duration;

use axum::Router;
use axum::extract::State;
use axum::response::Response;
use axum::routing::get;
use futures::FutureExt;
use futures::future::join_all;
use serde::Deserialize;
use serde_json::{Map, Value, json};

use super::{MODULES, ServerModule, TileContext, TileProvider};
use crate::auth::settings::{effective_time_zone, load_settings};
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::schema::{Schema, display_currency, object};
use crate::scope::Scope;
use crate::shared::money::Currency;
use crate::web::{Query, ok};

pub const MODULE: ServerModule =
    ServerModule { router: Some(router), tiles: &[CLOCK_TILE], ..ServerModule::new("home") };

/// The big clock ticks in the browser, so its only data is the zone to read the time in: the user's own, else `APP_TZ`.
/// It lives here because the clock belongs to no other module's data.
const CLOCK_TILE: TileProvider =
    TileProvider { id: "home-clock", load: |_, ctx| async move { Ok(json!({ "timeZone": ctx.time_zone })) }.boxed() };

/// How long a tile may take before it answers `timeout` and the others go on without it.
const TILE_TIMEOUT: Duration = Duration::from_secs(5);

static HOME_QUERY: LazyLock<Schema> = LazyLock::new(|| object([("currency", display_currency())]));

#[derive(Deserialize)]
struct HomeQuery {
    currency: Currency,
}

fn router() -> Router<Deps> {
    Router::new().route("/", get(home))
}

/// One provider's answer. A failure costs only its own tile: a coded error (such as rates_missing) is the tile's answer,
/// one that takes over 5 seconds reads as `timeout`, and anything else is logged and reads as `failed`.
async fn load_tile(deps: Deps, tile: &TileProvider, ctx: TileContext) -> (String, Value) {
    let failure = |code: &str| json!({ "ok": false, "error": code });
    let result = match tokio::time::timeout(TILE_TIMEOUT, (tile.load)(deps, ctx)).await {
        Ok(Ok(data)) => json!({ "ok": true, "data": data }),
        Ok(Err(ApiError::Http(error))) => failure(&error.code),
        Ok(Err(error)) => {
            eprintln!("[home] tile {} failed: {error}", tile.id);
            failure("failed")
        }
        Err(_) => {
            eprintln!("[home] tile {} timed out after {} ms", tile.id, TILE_TIMEOUT.as_millis());
            failure("timeout")
        }
    };
    (tile.id.to_string(), result)
}

async fn home(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    let HomeQuery { currency } = query.parse(&HOME_QUERY)?;
    // The connection goes back before the tiles take theirs.
    let settings = load_settings(&mut *deps.db.acquire().await?, scope.user_id).await?;
    let ctx = TileContext {
        today: scope.today(),
        currency,
        scope,
        time_zone: effective_time_zone(&settings, &deps.env),
        settings,
        rate_book: Arc::default(),
    };
    let shown = MODULES
        .iter()
        .flat_map(|module| module.tiles)
        .filter(|tile| !ctx.settings.home.hidden.iter().any(|hidden| hidden == tile.id))
        .map(|tile| load_tile(deps.clone(), tile, ctx.clone()));
    let tiles: Map<String, Value> = join_all(shown).await.into_iter().collect();
    ok(json!({ "today": ctx.today, "currency": currency, "tiles": tiles }))
}
