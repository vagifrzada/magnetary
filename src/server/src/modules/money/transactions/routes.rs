//! /api/money/transactions, /transfers and /crypto-moves.

use std::sync::LazyLock;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::{get, patch, post};
use serde::Deserialize;
use uuid::Uuid;

use super::service::{
    create_crypto_move, create_expense_or_income, create_transfer, delete_transaction, list_transactions,
    patch_transaction,
};
use crate::deps::Deps;
use crate::errors::Res;
use crate::schema::{
    Schema, array, both_or_neither, currency_code, display_currency, given_together, iso_date, month, nullable, object,
    one_of, positive_money_string, string, uuid,
};
use crate::scope::Scope;
use crate::shared::money::Currency;
use crate::web::{Body, Query, created, id_param, no_content, ok};

const ORIGINAL_MESSAGE: &str = "Give both the original amount and its currency, or neither.";

/// The most categories one expense or income can carry besides its main one. The amount counts only in the main one,
/// never in these (spending, limits and charts ignore them); repeats and the main one are dropped.
pub const MAX_EXTRA_CATEGORIES: usize = 10;
/// The most tags one expense or income can carry; repeats are dropped.
pub const MAX_TAGS: usize = 10;

fn note() -> Schema {
    string().max(500)
}

fn ids(most: usize) -> Schema {
    array(uuid()).max(most as i64)
}

static TRANSACTION_CREATE: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("id", uuid().optional()),
        ("accountId", uuid()),
        ("kind", one_of(&["expense", "income"])),
        ("amount", positive_money_string()),
        ("categoryId", uuid()),
        ("extraCategoryIds", ids(MAX_EXTRA_CATEGORIES).optional()),
        ("tagIds", ids(MAX_TAGS).optional()),
        ("date", iso_date()),
        ("note", note().optional()),
        ("originalAmount", positive_money_string().optional()),
        ("originalCurrency", currency_code().optional()),
    ])
    .rule(both_or_neither("originalAmount", "originalCurrency", ORIGINAL_MESSAGE))
});

static TRANSACTION_PATCH: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("amount", positive_money_string()),
        ("categoryId", uuid()),
        ("extraCategoryIds", ids(MAX_EXTRA_CATEGORIES)),
        ("tagIds", ids(MAX_TAGS)),
        ("date", iso_date()),
        ("note", note()),
        ("originalAmount", positive_money_string().nullable()),
        ("originalCurrency", currency_code().nullable()),
    ])
    .partial()
    .rule(given_together("originalAmount", "originalCurrency", ORIGINAL_MESSAGE))
});

static TRANSFER_CREATE: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("id", uuid().optional()),
        ("fromAccountId", uuid()),
        ("toAccountId", uuid()),
        ("amountOut", positive_money_string()),
        ("amountIn", positive_money_string()),
        ("date", iso_date()),
        ("note", note().optional()),
    ])
    .rule(|value, found| {
        if value["toAccountId"] == value["fromAccountId"] {
            found.issue("toAccountId", "Pick a different account to move the money to.");
        }
    })
});

static CRYPTO_MOVE_CREATE: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("id", uuid().optional()),
        ("accountId", uuid()),
        ("direction", one_of(&["from_crypto", "to_crypto"])),
        ("amount", positive_money_string()),
        ("date", iso_date()),
        ("note", note().optional()),
    ])
});

static TRANSACTIONS_QUERY: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("month", month().optional()),
        ("accountId", uuid().optional()),
        ("categoryId", uuid().optional()),
        ("tagId", uuid().optional()),
        ("kind", one_of(&["expense", "income", "transfer", "correction", "from_crypto", "to_crypto"]).optional()),
        ("currency", display_currency().optional()),
    ])
});

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransactionCreate {
    pub id: Option<Uuid>,
    pub account_id: Uuid,
    pub kind: String,
    pub amount: String,
    pub category_id: Uuid,
    #[serde(default)]
    pub extra_category_ids: Vec<Uuid>,
    #[serde(default)]
    pub tag_ids: Vec<Uuid>,
    pub date: String,
    #[serde(default)]
    pub note: String,
    pub original_amount: Option<String>,
    pub original_currency: Option<Currency>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransactionPatch {
    pub amount: Option<String>,
    pub category_id: Option<Uuid>,
    pub extra_category_ids: Option<Vec<Uuid>>,
    pub tag_ids: Option<Vec<Uuid>>,
    pub date: Option<String>,
    pub note: Option<String>,
    #[serde(default, deserialize_with = "nullable")]
    pub original_amount: Option<Option<String>>,
    #[serde(default, deserialize_with = "nullable")]
    pub original_currency: Option<Option<Currency>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferCreate {
    pub id: Option<Uuid>,
    pub from_account_id: Uuid,
    pub to_account_id: Uuid,
    pub amount_out: String,
    pub amount_in: String,
    pub date: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CryptoMoveCreate {
    pub id: Option<Uuid>,
    pub account_id: Uuid,
    pub direction: String,
    pub amount: String,
    pub date: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransactionsQuery {
    pub month: Option<String>,
    pub account_id: Option<Uuid>,
    pub category_id: Option<Uuid>,
    pub tag_id: Option<Uuid>,
    pub kind: Option<String>,
    pub currency: Option<Currency>,
}

/// Merged into /api/money.
pub fn router() -> Router<Deps> {
    Router::new()
        .route("/transactions", get(list).post(create))
        .route("/transactions/{id}", patch(change).delete(remove))
        .route("/transfers", post(transfer))
        .route("/crypto-moves", post(crypto_move))
}

async fn list(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    let query = query.parse(&TRANSACTIONS_QUERY)?;
    ok(list_transactions(&mut *deps.db.acquire().await?, scope, query).await?)
}

async fn create(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let input = body.parse(&TRANSACTION_CREATE)?;
    let (view, new) = create_expense_or_income(&mut *deps.db.acquire().await?, scope, input).await?;
    created(view, new)
}

async fn transfer(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let input = body.parse(&TRANSFER_CREATE)?;
    let (view, new) = create_transfer(&mut *deps.db.acquire().await?, scope, input).await?;
    created(view, new)
}

async fn crypto_move(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let input = body.parse(&CRYPTO_MOVE_CREATE)?;
    let (view, new) = create_crypto_move(&mut *deps.db.acquire().await?, scope, input).await?;
    created(view, new)
}

async fn change(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, body: Body) -> Res<Response> {
    let id = id_param(&id)?;
    let patch = body.parse(&TRANSACTION_PATCH)?;
    ok(patch_transaction(&mut *deps.db.acquire().await?, scope, id, patch).await?)
}

async fn remove(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    let id = id_param(&id)?;
    delete_transaction(&mut *deps.db.acquire().await?, scope, id).await?;
    no_content()
}
