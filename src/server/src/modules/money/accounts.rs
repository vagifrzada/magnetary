//! Bank and cash accounts (/api/money/accounts), and the account reads and deletes the wallets share.

use std::sync::LazyLock;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::{get, patch, post};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::FromRow;
use uuid::Uuid;

use super::fx::load_rate_book;
use super::public::{NewTransaction, insert_transaction};
use super::seed::unrecorded_id;
use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::schema::{Schema, boolean, currency_code, display_currency, iso_date, money_string, object, one_of, string};
use crate::scope::Scope;
use crate::shared::money::{Currency, amount_to_minor};
use crate::sql;
use crate::web::{Body, Query, answer, id_param, no_content, ok};

/// An `accounts` row (select `ACCOUNT_COLUMNS`). `kind` is `bank`, `cash` or `wallet`.
#[derive(Clone, Debug, FromRow)]
pub struct AccountRow {
    pub id: Uuid,
    pub name: String,
    #[sqlx(rename = "type")]
    pub kind: String,
    pub currency: Currency,
    pub opening_balance_minor: i64,
    pub opened_on: String,
    pub archived: bool,
    pub created_at: DateTime<Utc>,
}

pub const ACCOUNT_COLUMNS: &str =
    "id, name, type::text, currency, opening_balance_minor, opened_on::text, archived, created_at";

/// An account as the API returns it (select `VIEW_COLUMNS`).
#[derive(Clone, Debug, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct AccountView {
    pub id: Uuid,
    pub name: String,
    #[serde(rename = "type")]
    #[sqlx(rename = "type")]
    pub kind: String,
    pub currency: Currency,
    /// The opening balance plus every signed transaction amount.
    pub balance_minor: i64,
    pub archived: bool,
    /// The balance converted at today's rate; present only when `?currency=` is given.
    #[sqlx(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_minor: Option<i64>,
}

const VIEW_COLUMNS: &str = "id, name, type::text, currency, archived, (opening_balance_minor + coalesce(
    (select sum(t.amount_minor) from transactions t where t.account_id = accounts.id), 0))::bigint as balance_minor";

/// The account must exist (404) and accept new rows (409 `account_archived`).
pub async fn require_open_account(conn: &mut Conn, scope: Scope, account_id: Uuid) -> Res<AccountRow> {
    let account: AccountRow =
        sqlx::query_as(sql!("select {ACCOUNT_COLUMNS} from accounts where id = $1 and user_id = $2"))
            .bind(account_id)
            .bind(scope.user_id)
            .fetch_optional(conn)
            .await?
            .ok_or_else(ApiError::not_found)?;
    if account.archived { Err(ApiError::new(409, "account_archived")) } else { Ok(account) }
}

pub fn not_a_manual_account() -> ApiError {
    ApiError::with(400, "not_a_manual_account", "Pick a bank or cash account.")
}

fn require_manual(kind: &str) -> Res<()> {
    if kind == "wallet" { Err(not_a_manual_account()) } else { Ok(()) }
}

/// 400 `not_a_manual_account` for a wallet: those are renamed, archived and read through /api/crypto/wallets, and
/// /api/money/accounts is for bank and cash only.
pub fn require_manual_account(account: &AccountRow) -> Res<()> {
    require_manual(&account.kind)
}

/// Deletes an account row with every transaction on it; call it inside a transaction that has locked the row. A
/// transfer's other side stays on the other account as a correction in Unrecorded, so that account's balance does not
/// move. Bills and month rows that named the account keep no account (their foreign keys set null).
pub async fn delete_account_row(conn: &mut Conn, scope: Scope, account: &AccountRow) -> Res<()> {
    let groups: Vec<Uuid> = sqlx::query_scalar(
        "select transfer_group_id from transactions
         where user_id = $1 and account_id = $2 and transfer_group_id is not null",
    )
    .bind(scope.user_id)
    .bind(account.id)
    .fetch_all(&mut *conn)
    .await?;
    if !groups.is_empty() {
        let unrecorded = unrecorded_id(conn, scope).await?;
        sqlx::query(
            "update transactions set kind = 'correction', category_id = $4, transfer_group_id = null,
               note = case when note <> '' then note
                 else 'Transfer ' || case when amount_minor < 0 then 'to' else 'from' end || ' ' || $5 end
             where user_id = $1 and account_id <> $2 and transfer_group_id = any($3)",
        )
        .bind(scope.user_id)
        .bind(account.id)
        .bind(&groups)
        .bind(unrecorded)
        .bind(&account.name)
        .execute(&mut *conn)
        .await?;
    }
    sqlx::query("delete from transactions where account_id = $1 and user_id = $2")
        .bind(account.id)
        .bind(scope.user_id)
        .execute(&mut *conn)
        .await?;
    sqlx::query("delete from accounts where id = $1 and user_id = $2")
        .bind(account.id)
        .bind(scope.user_id)
        .execute(conn)
        .await?;
    Ok(())
}

/// Bank and cash accounts with their current balances, oldest first; `all` adds the archived ones. A wallet is left
/// out: it counts toward net worth only through its tokens (`crypto_usd_minor`).
pub async fn account_views(conn: &mut Conn, scope: Scope, all: bool) -> Res<Vec<AccountView>> {
    Ok(sqlx::query_as(sql!(
        "select {VIEW_COLUMNS} from accounts where user_id = $1 and type in ('bank', 'cash') and ($2 or not archived)
         order by created_at, name"
    ))
    .bind(scope.user_id)
    .bind(all)
    .fetch_all(conn)
    .await?)
}

static LIST_QUERY: LazyLock<Schema> = LazyLock::new(|| object([("currency", display_currency().optional())]));

fn account_name() -> Schema {
    string().trim().min(1).max(60)
}

/// The types a person can create by hand; a wallet account is made by adding a wallet.
fn manual_type() -> Schema {
    one_of(&["bank", "cash"])
}

static ACCOUNT_CREATE: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("name", account_name()),
        ("type", manual_type()),
        ("currency", currency_code()),
        ("openingBalance", money_string()),
    ])
});

/// A currency change keeps every amount's number and only relabels it, for an account opened in the wrong currency.
static ACCOUNT_PATCH: LazyLock<Schema> = LazyLock::new(|| {
    object([("name", account_name()), ("type", manual_type()), ("currency", currency_code()), ("archived", boolean())])
        .partial()
});

static SET_BALANCE: LazyLock<Schema> = LazyLock::new(|| object([("balance", money_string()), ("date", iso_date())]));

#[derive(Deserialize)]
struct ListQuery {
    currency: Option<Currency>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AccountCreate {
    name: String,
    #[serde(rename = "type")]
    kind: String,
    currency: Currency,
    opening_balance: String,
}

#[derive(Deserialize)]
struct AccountPatch {
    name: Option<String>,
    #[serde(rename = "type")]
    kind: Option<String>,
    currency: Option<Currency>,
    archived: Option<bool>,
}

#[derive(Deserialize)]
struct SetBalance {
    balance: String,
    date: String,
}

/// Mounted at /api/money/accounts.
pub fn router() -> Router<Deps> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/{id}", patch(change).delete(remove))
        .route("/{id}/set-balance", post(set_balance))
}

async fn list(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    let ListQuery { currency } = query.parse(&LIST_QUERY)?;
    let mut conn = deps.db.acquire().await?;
    let mut views = account_views(&mut conn, scope, query.get("all") == Some("1")).await?;
    if let Some(currency) = currency {
        let rates = load_rate_book(&mut conn).await?;
        let today = scope.today();
        for view in &mut views {
            view.display_minor = Some(rates.convert(view.balance_minor, view.currency, currency, &today)?);
        }
    }
    ok(views)
}

async fn create(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let body: AccountCreate = body.parse(&ACCOUNT_CREATE)?;
    let opening = amount_to_minor(&body.opening_balance, "openingBalance")?;
    let view: AccountView = sqlx::query_as(sql!(
        "insert into accounts (user_id, name, type, currency, opening_balance_minor, opened_on)
         values ($1, $2, $3::account_type, $4, $5, $6::date) returning {VIEW_COLUMNS}"
    ))
    .bind(scope.user_id)
    .bind(body.name)
    .bind(body.kind)
    .bind(body.currency)
    .bind(opening)
    .bind(scope.today())
    .fetch_one(&mut *deps.db.acquire().await?)
    .await?;
    answer(201, view)
}

async fn change(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, body: Body) -> Res<Response> {
    let id = id_param(&id)?;
    let mut conn = deps.db.acquire().await?;
    let account: AccountView =
        sqlx::query_as(sql!("select {VIEW_COLUMNS} from accounts where id = $1 and user_id = $2"))
            .bind(id)
            .bind(scope.user_id)
            .fetch_optional(&mut *conn)
            .await?
            .ok_or_else(ApiError::not_found)?;
    require_manual(&account.kind)?;
    let patch: AccountPatch = body.parse(&ACCOUNT_PATCH)?;
    if patch.archived == Some(true) && account.balance_minor != 0 {
        return Err(ApiError::new(409, "balance_not_zero"));
    }
    let view: AccountView = sqlx::query_as(sql!(
        "update accounts set name = coalesce($3, name), type = coalesce($4::account_type, type),
           currency = coalesce($5, currency), archived = coalesce($6, archived)
         where id = $1 and user_id = $2 returning {VIEW_COLUMNS}"
    ))
    .bind(id)
    .bind(scope.user_id)
    .bind(patch.name)
    .bind(patch.kind)
    .bind(patch.currency)
    .bind(patch.archived)
    .fetch_one(&mut *conn)
    .await?;
    ok(view)
}

/// The account, locked, so two changes that start from its balance wait for each other.
async fn lock_manual_account(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<AccountRow> {
    let account: AccountRow =
        sqlx::query_as(sql!("select {ACCOUNT_COLUMNS} from accounts where id = $1 and user_id = $2 for update"))
            .bind(id)
            .bind(scope.user_id)
            .fetch_optional(conn)
            .await?
            .ok_or_else(ApiError::not_found)?;
    require_manual_account(&account)?;
    Ok(account)
}

/// Deletes a bank or cash account with every transaction on it (see `delete_account_row`).
async fn remove(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    let id = id_param(&id)?;
    let mut tx = deps.db.begin().await?;
    let account = lock_manual_account(&mut tx, scope, id).await?;
    delete_account_row(&mut tx, scope, &account).await?;
    tx.commit().await?;
    no_content()
}

/// Books the difference between the balance given and the one the rows add up to as a correction in Unrecorded.
async fn set_balance(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, body: Body) -> Res<Response> {
    let id = id_param(&id)?;
    let body: SetBalance = body.parse(&SET_BALANCE)?;
    let target = amount_to_minor(&body.balance, "balance")?;
    let mut tx = deps.db.begin().await?;
    if lock_manual_account(&mut tx, scope, id).await?.archived {
        return Err(ApiError::new(409, "account_archived"));
    }
    let account: AccountView =
        sqlx::query_as(sql!("select {VIEW_COLUMNS} from accounts where id = $1")).bind(id).fetch_one(&mut *tx).await?;
    let difference = target - account.balance_minor;
    let correction = if difference == 0 {
        None
    } else {
        let row = NewTransaction {
            account_id: id,
            kind: "correction".into(),
            amount_minor: difference,
            category_id: Some(unrecorded_id(&mut tx, scope).await?),
            date: body.date,
            ..NewTransaction::default()
        };
        Some(insert_transaction(&mut tx, scope, row).await?)
    };
    tx.commit().await?;
    ok(json!({ "account": AccountView { balance_minor: target, ..account }, "correction": correction }))
}
