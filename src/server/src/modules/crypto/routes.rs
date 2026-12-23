//! /api/crypto: wallets and token modes.

use std::sync::LazyLock;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::{get, post, put};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::Connection;
use uuid::Uuid;

use super::chain::{Chain, Family, TokenMode, contains_secret};
use super::insights::wallet_insights;
use super::service::{Display, wallet_detail, wallets_view};
use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::modules::money::public::{ACCOUNT_COLUMNS, AccountRow, delete_account_row};
use crate::schema::{Schema, boolean, display_currency, object, one_of, string};
use crate::scope::Scope;
use crate::shared::money::Currency;
use crate::sql;
use crate::web::{Body, Query, answer, created, id_param, no_content, ok};

const SECRET_MESSAGE: &str = "That looks like a private key or seed phrase. Paste the public address instead.";

static CURRENCY_QUERY: LazyLock<Schema> = LazyLock::new(|| object([("currency", display_currency().default("USD"))]));

#[derive(Deserialize)]
struct CurrencyQuery {
    currency: Currency,
}

fn has_no_secret(text: &Value) -> bool {
    !text.as_str().is_some_and(contains_secret)
}

/// The label is stored and shown, so a secret is refused there as well.
fn label() -> Schema {
    string().trim().min(1).max(60).refine(has_no_secret, SECRET_MESSAGE)
}

/// The family of a checked body, and its address in the stored form when it is valid.
fn normalized(wallet: &Value) -> Option<(Family, Option<String>)> {
    let family: Family = serde_json::from_value(wallet["family"].clone()).ok()?;
    Some((family, family.normalize_address(wallet["address"].as_str()?)))
}

/// Only a public address is ever accepted. The secret check sits on the field so it runs even when another field is
/// invalid; the address format is checked once the whole object is valid.
static WALLET_CREATE: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("label", label()),
        ("family", one_of(&["solana", "evm"])),
        ("address", string().refine(has_no_secret, SECRET_MESSAGE)),
    ])
    .strict()
    .rule(|wallet, found| {
        if has_no_secret(&wallet["address"])
            && let Some((family, None)) = normalized(wallet)
        {
            found.issue("address", format!("Enter a valid {} address.", family.name()));
        }
    })
    .map(|mut wallet| {
        if let Some((_, Some(address))) = normalized(&wallet) {
            wallet["address"] = json!(address);
        }
        wallet
    })
});

#[derive(Deserialize)]
struct WalletCreate {
    label: String,
    family: Family,
    address: String,
}

static WALLET_PATCH: LazyLock<Schema> =
    LazyLock::new(|| object([("label", label()), ("archived", boolean())]).strict().partial());

#[derive(Deserialize)]
struct WalletPatch {
    label: Option<String>,
    archived: Option<bool>,
}

static TOKEN_MODE_PUT: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("chain", one_of(&["solana", "ethereum"])),
        ("token", string().min(1).max(100)),
        ("mode", one_of(&["auto", "hidden", "shown"])),
    ])
});

#[derive(Deserialize)]
struct TokenModePut {
    chain: Chain,
    token: String,
    mode: TokenMode,
}

pub fn router() -> Router<Deps> {
    Router::new()
        .route("/wallets", get(list).post(create))
        .route("/wallets/refresh", post(refresh_all))
        .route("/wallets/{id}", get(detail).patch(update).delete(remove))
        .route("/wallets/{id}/insights", get(insights))
        .route("/wallets/{id}/refresh", post(refresh))
        .route("/token-modes", put(set_token_mode))
}

/// Refuses a body that has a private key or seed phrase in the address or the label. It runs before the schema, so a
/// secret is refused whatever else is wrong with the body, and it is never echoed back or logged.
fn refuse_secrets(body: &Body) -> Res<()> {
    let mut texts = ["address", "label"].iter().filter_map(|field| body.value()?.get(field));
    if texts.all(has_no_secret) { Ok(()) } else { Err(ApiError::with(400, "looks_like_secret", SECRET_MESSAGE)) }
}

/// What Refresh and Unarchive do: every chain that is not already syncing waits for its turn, and the wallet is queued.
async fn queue_sync(deps: &Deps, conn: &mut Conn, scope: Scope, id: Uuid) -> Res<()> {
    sqlx::query(
        "update wallet_chains set status = 'queued' where wallet_id = $1 and user_id = $2 and status <> 'syncing'",
    )
    .bind(id)
    .bind(scope.user_id)
    .execute(conn)
    .await?;
    deps.crypto.queue.enqueue(id);
    Ok(())
}

/// Whether the wallet is archived; 404 for a missing one.
async fn is_archived(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<bool> {
    sqlx::query_scalar(
        "select a.archived from wallets w join accounts a on a.id = w.account_id
         where w.account_id = $1 and w.user_id = $2",
    )
    .bind(id)
    .bind(scope.user_id)
    .fetch_optional(conn)
    .await?
    .ok_or_else(ApiError::not_found)
}

async fn list(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    let CurrencyQuery { currency } = query.parse(&CURRENCY_QUERY)?;
    let mut conn = deps.db.acquire().await?;
    let display = Display::load(&mut conn, scope, currency).await?;
    ok(wallets_view(&mut conn, scope, &display).await?)
}

async fn create(State(deps): State<Deps>, scope: Scope, query: Query, body: Body) -> Res<Response> {
    refuse_secrets(&body)?;
    let wallet: WalletCreate = body.parse(&WALLET_CREATE)?;
    let CurrencyQuery { currency } = query.parse(&CURRENCY_QUERY)?;
    let mut conn = deps.db.acquire().await?;
    let id = add_wallet(&mut conn, scope, &wallet).await.map_err(|error| {
        if error.is_unique_violation() {
            ApiError::with(409, "wallet_exists", "That wallet is already added.")
        } else {
            error
        }
    })?;
    deps.crypto.queue.enqueue(id);
    let display = Display::load(&mut conn, scope, currency).await?;
    created(wallet_detail(&mut conn, scope, id, &display).await?.wallet, true)
}

async fn add_wallet(conn: &mut Conn, scope: Scope, wallet: &WalletCreate) -> Res<Uuid> {
    let mut tx = conn.begin().await?;
    let id: Uuid = sqlx::query_scalar(
        "insert into accounts (user_id, name, type, currency, opening_balance_minor, opened_on)
         values ($1, $2, 'wallet', 'USD', 0, $3::date) returning id",
    )
    .bind(scope.user_id)
    .bind(&wallet.label)
    .bind(scope.today())
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query("insert into wallets (account_id, user_id, family, address) values ($1, $2, $3, $4)")
        .bind(id)
        .bind(scope.user_id)
        .bind(wallet.family)
        .bind(&wallet.address)
        .execute(&mut *tx)
        .await?;
    for chain in wallet.family.chains() {
        sqlx::query("insert into wallet_chains (wallet_id, user_id, chain) values ($1, $2, $3)")
            .bind(id)
            .bind(scope.user_id)
            .bind(chain)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(id)
}

async fn detail(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, query: Query) -> Res<Response> {
    let CurrencyQuery { currency } = query.parse(&CURRENCY_QUERY)?;
    let id = id_param(&id)?;
    let mut conn = deps.db.acquire().await?;
    let display = Display::load(&mut conn, scope, currency).await?;
    ok(wallet_detail(&mut conn, scope, id, &display).await?)
}

async fn insights(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, query: Query) -> Res<Response> {
    let id = id_param(&id)?;
    let CurrencyQuery { currency } = query.parse(&CURRENCY_QUERY)?;
    let display = Display::load(&mut *deps.db.acquire().await?, scope, currency).await?;
    ok(wallet_insights(&deps.db, scope, &deps.crypto.prices, id, &display).await?)
}

/// A wallet is renamed and archived here, never through /api/money/accounts, so the account name and the label stay
/// equal.
async fn update(
    State(deps): State<Deps>,
    scope: Scope,
    Path(id): Path<String>,
    query: Query,
    body: Body,
) -> Res<Response> {
    let id = id_param(&id)?;
    refuse_secrets(&body)?;
    let patch: WalletPatch = body.parse(&WALLET_PATCH)?;
    let CurrencyQuery { currency } = query.parse(&CURRENCY_QUERY)?;
    let mut conn = deps.db.acquire().await?;
    let was_archived = is_archived(&mut conn, scope, id).await?;
    sqlx::query(
        "update accounts set name = coalesce($3, name), archived = coalesce($4, archived) where id = $1 and user_id = $2",
    )
    .bind(id)
    .bind(scope.user_id)
    .bind(&patch.label)
    .bind(patch.archived)
    .execute(&mut *conn)
    .await?;
    // A wallet that comes back syncs again, as if it had been refreshed.
    if was_archived && patch.archived == Some(false) {
        queue_sync(&deps, &mut conn, scope, id).await?;
    }
    let display = Display::load(&mut conn, scope, currency).await?;
    ok(wallet_detail(&mut conn, scope, id, &display).await?.wallet)
}

/// Deletes a wallet: its chains, tokens and transfers, its account row and any income recorded against it. A sync still
/// running for it finds no wallet and its writes fail harmlessly.
async fn remove(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    let id = id_param(&id)?;
    let mut tx = deps.db.begin().await?;
    let account: AccountRow = sqlx::query_as(sql!(
        "select {ACCOUNT_COLUMNS} from accounts where id = $1 and user_id = $2 and type = 'wallet' for update"
    ))
    .bind(id)
    .bind(scope.user_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(ApiError::not_found)?;
    sqlx::query("delete from wallets where account_id = $1 and user_id = $2")
        .bind(id)
        .bind(scope.user_id)
        .execute(&mut *tx)
        .await?;
    delete_account_row(&mut tx, scope, &account).await?;
    tx.commit().await?;
    no_content()
}

/// Refreshes every wallet that is not archived at once, as each one's Refresh would, and answers the new list.
async fn refresh_all(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    let CurrencyQuery { currency } = query.parse(&CURRENCY_QUERY)?;
    let mut conn = deps.db.acquire().await?;
    let active: Vec<Uuid> = sqlx::query_scalar(
        "select w.account_id from wallets w join accounts a on a.id = w.account_id
         where w.user_id = $1 and not a.archived",
    )
    .bind(scope.user_id)
    .fetch_all(&mut *conn)
    .await?;
    for id in active {
        queue_sync(&deps, &mut conn, scope, id).await?;
    }
    let display = Display::load(&mut conn, scope, currency).await?;
    answer(202, wallets_view(&mut conn, scope, &display).await?)
}

async fn refresh(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, query: Query) -> Res<Response> {
    let id = id_param(&id)?;
    let CurrencyQuery { currency } = query.parse(&CURRENCY_QUERY)?;
    let mut conn = deps.db.acquire().await?;
    if is_archived(&mut conn, scope, id).await? {
        return Err(ApiError::new(409, "wallet_archived"));
    }
    queue_sync(&deps, &mut conn, scope, id).await?;
    let display = Display::load(&mut conn, scope, currency).await?;
    answer(202, wallet_detail(&mut conn, scope, id, &display).await?.wallet)
}

/// No row means `auto`.
async fn set_token_mode(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let TokenModePut { chain, token, mode } = body.parse(&TOKEN_MODE_PUT)?;
    let query = if mode == TokenMode::Auto {
        sqlx::query("delete from token_modes where user_id = $1 and chain = $2 and token = $3")
    } else {
        sqlx::query(
            "insert into token_modes (user_id, chain, token, mode) values ($1, $2, $3, $4)
             on conflict (user_id, chain, token) do update set mode = excluded.mode",
        )
    };
    let query = query.bind(scope.user_id).bind(chain).bind(token);
    let query = if mode == TokenMode::Auto { query } else { query.bind(mode) };
    query.execute(&deps.db).await?;
    no_content()
}

#[cfg(test)]
mod tests {
    use super::*;

    const SOL: &str = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const PHRASE: &str = "cat dog fox cow ant bee eel elk emu hen owl pig";

    /// The path and message of each issue.
    fn issues(schema: &Schema, body: Value) -> Vec<(Vec<Value>, String)> {
        let found = schema.check(Some(&body)).err().unwrap_or_default();
        found.into_iter().map(|issue| (issue.path, issue.message)).collect()
    }

    #[test]
    fn a_wallet_is_stored_under_its_normal_address() {
        let body = json!({ "label": " Main ", "family": "evm", "address": format!(" 0x{} ", "A".repeat(40)) });
        let stored = json!({ "label": "Main", "family": "evm", "address": format!("0x{}", "a".repeat(40)) });
        assert_eq!(WALLET_CREATE.check(Some(&body)).unwrap(), stored);
        for (family, address, name) in [("evm", SOL, "Ethereum"), ("solana", "nope", "Solana")] {
            let found = issues(&WALLET_CREATE, json!({ "label": "x", "family": family, "address": address }));
            assert_eq!(found, [(vec![json!("address")], format!("Enter a valid {name} address."))]);
        }
        for body in [
            json!({ "label": "  ", "family": "solana", "address": SOL }),
            json!({ "label": "x".repeat(61), "family": "solana", "address": SOL }),
            json!({ "label": "x", "family": "solana", "address": SOL, "extra": 1 }),
        ] {
            assert!(!WALLET_CREATE.accepts(&body), "{body}");
        }
    }

    #[test]
    fn a_secret_is_named_whatever_else_is_wrong() {
        let secret = |field: &str| vec![(vec![json!(field)], SECRET_MESSAGE.to_string())];
        for address in [format!("{SOL} {PHRASE}"), format!("{SOL} {}", "f".repeat(64)), PHRASE.into()] {
            let body = json!({ "label": "x", "family": "solana", "address": address });
            assert_eq!(issues(&WALLET_CREATE, body), secret("address"));
            let body = json!({ "label": "x", "family": "bitcoin", "address": address });
            assert!(issues(&WALLET_CREATE, body).contains(&secret("address")[0]));
        }
        for label in [PHRASE.to_string(), PHRASE.replace(' ', ", ")] {
            let body = json!({ "label": label, "family": "solana", "address": SOL });
            assert_eq!(issues(&WALLET_CREATE, body), secret("label"));
            assert_eq!(issues(&WALLET_PATCH, json!({ "label": label })), secret("label"));
        }
    }
}
