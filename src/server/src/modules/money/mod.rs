//! Accounts, categories and limits, tags, transactions, exchange rates and net worth.

mod accounts;
mod categories;
mod drafts;
mod fx;
mod jobs;
mod networth;
pub mod public;
mod seed;
mod tags;
mod transactions;

use std::sync::LazyLock;

use axum::Router;
use axum::extract::State;
use axum::response::Response;
use axum::routing::get;
use futures::FutureExt;
use serde::Deserialize;

use super::{ServerModule, TileProvider};
use crate::deps::Deps;
use crate::errors::{ApiError, Res, is_unique_violation};
use crate::schema::{Schema, coerced_number, display_currency, object};
use crate::scope::Scope;
use crate::shared::money::Currency;
use crate::web::{Query, ok};

pub const MODULE: ServerModule = ServerModule {
    router: Some(router),
    seed_user: Some(|conn, scope| seed::seed_categories(conn, scope).boxed()),
    jobs: jobs::JOBS,
    tiles: &[TileProvider { id: "money-net-worth", load: |deps, ctx| networth::load_tile(deps, ctx).boxed() }],
    ..ServerModule::new("money")
};

fn router() -> Router<Deps> {
    Router::new()
        .nest("/accounts", accounts::router())
        .nest("/categories", categories::router())
        .nest("/tags", tags::router())
        .nest("/drafts", drafts::router())
        .merge(transactions::router())
        .route("/networth", get(networth_history))
}

static NETWORTH_QUERY: LazyLock<Schema> = LazyLock::new(|| {
    object([("currency", display_currency()), ("days", coerced_number().int().min(1).max(730).default(365))])
});

#[derive(Deserialize)]
struct NetworthQuery {
    currency: Currency,
    days: i64,
}

async fn networth_history(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    let NetworthQuery { currency, days } = query.parse(&NETWORTH_QUERY)?;
    let mut conn = deps.db.acquire().await?;
    let rates = fx::load_rate_book(&mut conn).await?;
    ok(networth::networth_history(&mut conn, scope, &rates, &scope.today(), currency, days).await?)
}

/// A category or tag name that is taken is a 409; any other failure passes through.
fn name_taken(error: sqlx::Error) -> ApiError {
    if is_unique_violation(&error) { ApiError::new(409, "duplicate_name") } else { error.into() }
}
