//! Writing and listing transactions.

use std::collections::HashMap;

use serde::Serialize;
use sqlx::{Connection, FromRow};
use uuid::Uuid;

use super::routes::{CryptoMoveCreate, TransactionCreate, TransactionPatch, TransactionsQuery, TransferCreate};
use crate::db::Conn;
use crate::errors::{ApiError, Res};
use crate::modules::money::accounts::{not_a_manual_account, require_open_account};
use crate::modules::money::categories::category_fits;
use crate::modules::money::fx::load_rate_book;
use crate::scope::Scope;
use crate::shared::dates::last_day_of_month;
use crate::shared::money::{Currency, amount_to_minor, optional_amount_to_minor};
use crate::sql;

/// A row ready to insert: `amount_minor` already carries the sign that matches the kind.
#[derive(Clone, Debug, Default)]
pub struct NewTransaction {
    pub id: Option<Uuid>,
    pub account_id: Uuid,
    pub kind: String,
    pub amount_minor: i64,
    pub original_amount_minor: Option<i64>,
    pub original_currency: Option<Currency>,
    pub category_id: Option<Uuid>,
    pub extra_category_ids: Vec<Uuid>,
    pub tag_ids: Vec<Uuid>,
    pub date: String,
    pub note: String,
    pub transfer_group_id: Option<Uuid>,
    pub bill_id: Option<Uuid>,
    pub bill_month: Option<String>,
    pub month_bill_id: Option<Uuid>,
}

/// A transaction as the API returns it (select `VIEW_COLUMNS`); `currency` is its account's.
#[derive(Clone, Debug, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct TransactionView {
    pub id: Uuid,
    pub account_id: Uuid,
    pub kind: String,
    /// Signed, relative to the account: expense, to_crypto and transfer-out are negative.
    pub amount_minor: i64,
    pub currency: Currency,
    pub original_amount_minor: Option<i64>,
    pub original_currency: Option<Currency>,
    pub category_id: Option<Uuid>,
    /// More categories (expense and income only); the amount never counts in them.
    pub extra_category_ids: Vec<Uuid>,
    pub tag_ids: Vec<Uuid>,
    pub date: String,
    pub note: String,
    pub transfer_group_id: Option<Uuid>,
    pub bill_id: Option<Uuid>,
    pub bill_month: Option<String>,
    /// Converted at the row's date; present only when `?currency=` is given.
    #[sqlx(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_minor: Option<i64>,
    /// A correction's account balance just before it was entered; only on corrections in a list.
    #[sqlx(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub balance_before_minor: Option<i64>,
}

const VIEW_COLUMNS: &str = "id, account_id, kind::text, amount_minor,
    (select a.currency from accounts a where a.id = transactions.account_id) as currency, original_amount_minor,
    original_currency, category_id, extra_category_ids, tag_ids, date::text, note, transfer_group_id, bill_id,
    bill_month";

/// Expense, to_crypto and transfer-out are negative; income, from_crypto and transfer-in are positive.
fn is_negative(kind: &str) -> bool {
    kind == "expense" || kind == "to_crypto"
}

fn signed_amount(kind: &str, amount: &str) -> Res<i64> {
    let minor = amount_to_minor(amount, "amount")?;
    Ok(if is_negative(kind) { -minor } else { minor })
}

/// `ids` without repeats and without `not`, in the order given: how extra categories (never the main one) and tags are
/// stored.
fn distinct(ids: &[Uuid], not: Option<Uuid>) -> Vec<Uuid> {
    let mut kept = vec![];
    for id in ids {
        if Some(*id) != not && !kept.contains(id) {
            kept.push(*id);
        }
    }
    kept
}

/// 400 `unknown_category` or `category_kind_mismatch` unless the user's category takes rows of `kind`.
pub async fn require_category_of_kind(conn: &mut Conn, scope: Scope, category_id: Option<Uuid>, kind: &str) -> Res<()> {
    match category_id {
        Some(id) => require_categories_of_kind(conn, scope, &[id], kind).await,
        None => Err(ApiError::new(400, "unknown_category")),
    }
}

/// Every id must be one of the user's categories, of the row's kind; another user's reads as unknown.
async fn require_categories_of_kind(conn: &mut Conn, scope: Scope, ids: &[Uuid], kind: &str) -> Res<()> {
    if ids.is_empty() {
        return Ok(());
    }
    let kinds: Vec<String> =
        sqlx::query_scalar("select kind::text from categories where id = any($1) and user_id = $2")
            .bind(ids)
            .bind(scope.user_id)
            .fetch_all(conn)
            .await?;
    if kinds.len() != ids.len() {
        return Err(ApiError::new(400, "unknown_category"));
    }
    if kinds.iter().any(|found| !category_fits(found, kind)) {
        return Err(ApiError::new(400, "category_kind_mismatch"));
    }
    Ok(())
}

/// Every tag must be one of the user's tags; another user's reads as unknown.
async fn require_tags(conn: &mut Conn, scope: Scope, ids: &[Uuid]) -> Res<()> {
    if ids.is_empty() {
        return Ok(());
    }
    let found: i64 = sqlx::query_scalar("select count(*) from tags where id = any($1) and user_id = $2")
        .bind(ids)
        .bind(scope.user_id)
        .fetch_one(conn)
        .await?;
    if found == ids.len() as i64 { Ok(()) } else { Err(ApiError::new(400, "unknown_tag")) }
}

/// Inserts one row and returns its view. Reusable inside a database transaction (bill payment does). The account must
/// exist and be active, and an expense or income needs a category of its own kind. A wallet takes income only.
/// A row whose id already exists (for any user) is a 409 `id_conflict`.
pub async fn insert_transaction(conn: &mut Conn, scope: Scope, row: NewTransaction) -> Res<TransactionView> {
    let account = require_open_account(conn, scope, row.account_id).await?;
    let kind = row.kind.as_str();
    if account.kind == "wallet" && kind != "income" {
        return Err(if kind == "expense" {
            ApiError::with(400, "wallet_income_only", "Only income can be recorded against a wallet.")
        } else {
            not_a_manual_account()
        });
    }
    if kind == "expense" || kind == "income" {
        require_category_of_kind(conn, scope, row.category_id, kind).await?;
        require_categories_of_kind(conn, scope, &row.extra_category_ids, kind).await?;
        require_tags(conn, scope, &row.tag_ids).await?;
    } else if !row.extra_category_ids.is_empty() {
        return Err(ApiError::new(400, "category_kind_mismatch"));
    } else if !row.tag_ids.is_empty() {
        return Err(ApiError::new(400, "tags_not_allowed"));
    }
    sqlx::query_as(sql!(
        "insert into transactions (id, user_id, account_id, kind, amount_minor, original_amount_minor,
           original_currency, category_id, extra_category_ids, tag_ids, date, note, transfer_group_id, bill_id,
           bill_month, month_bill_id)
         values (coalesce($1, gen_random_uuid()), $2, $3, $4::tx_kind, $5, $6, $7, $8, $9, $10, $11::date, $12, $13,
           $14, $15, $16)
         on conflict (id) do nothing returning {VIEW_COLUMNS}"
    ))
    .bind(row.id)
    .bind(scope.user_id)
    .bind(row.account_id)
    .bind(row.kind)
    .bind(row.amount_minor)
    .bind(row.original_amount_minor)
    .bind(row.original_currency)
    .bind(row.category_id)
    .bind(row.extra_category_ids)
    .bind(row.tag_ids)
    .bind(row.date)
    .bind(row.note)
    .bind(row.transfer_group_id)
    .bind(row.bill_id)
    .bind(row.bill_month)
    .bind(row.month_bill_id)
    .fetch_optional(conn)
    .await?
    .ok_or_else(|| ApiError::new(409, "id_conflict"))
}

/// Extra categories and tags are sets: their order is not part of the content.
fn same_set(a: &[Uuid], b: &[Uuid]) -> bool {
    a.len() == b.len() && a.iter().all(|id| b.contains(id))
}

fn same_content(existing: &TransactionView, wanted: &NewTransaction) -> bool {
    existing.account_id == wanted.account_id
        && existing.kind == wanted.kind
        && existing.amount_minor == wanted.amount_minor
        && existing.category_id == wanted.category_id
        && same_set(&existing.extra_category_ids, &wanted.extra_category_ids)
        && same_set(&existing.tag_ids, &wanted.tag_ids)
        && existing.date == wanted.date
        && existing.note == wanted.note
        && existing.original_amount_minor == wanted.original_amount_minor
        && existing.original_currency == wanted.original_currency
}

async fn find(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<Option<TransactionView>> {
    Ok(sqlx::query_as(sql!("select {VIEW_COLUMNS} from transactions where id = $1 and user_id = $2"))
        .bind(id)
        .bind(scope.user_id)
        .fetch_optional(conn)
        .await?)
}

/// What a repeated POST with a known id answers: the stored row if the body matches it, else 409.
async fn replay(conn: &mut Conn, scope: Scope, wanted: &NewTransaction) -> Res<Option<TransactionView>> {
    let Some(id) = wanted.id else { return Ok(None) };
    match find(conn, scope, id).await? {
        Some(existing) if !same_content(&existing, wanted) => Err(ApiError::new(409, "id_conflict")),
        found => Ok(found),
    }
}

/// Inserts `row`. When it carries an id that was posted before, answers with the stored row (and false) if the content
/// matches, and 409 `id_conflict` if it does not.
async fn insert_once(conn: &mut Conn, scope: Scope, row: NewTransaction) -> Res<(TransactionView, bool)> {
    if let Some(repeated) = replay(conn, scope, &row).await? {
        return Ok((repeated, false));
    }
    match insert_transaction(conn, scope, row.clone()).await {
        Ok(view) => Ok((view, true)),
        // A twin request with the same id won the race between the check above and the insert.
        Err(error) if error.code() == Some("id_conflict") => {
            replay(conn, scope, &row).await?.map(|repeated| (repeated, false)).ok_or(error)
        }
        Err(error) => Err(error),
    }
}

/// An expense or income. The flag is false when the same id was posted before with the same body.
pub async fn create_expense_or_income(
    conn: &mut Conn,
    scope: Scope,
    input: TransactionCreate,
) -> Res<(TransactionView, bool)> {
    let row = NewTransaction {
        id: input.id,
        account_id: input.account_id,
        amount_minor: signed_amount(&input.kind, &input.amount)?,
        kind: input.kind,
        original_amount_minor: optional_amount_to_minor(input.original_amount.as_deref(), "originalAmount")?,
        original_currency: input.original_currency,
        category_id: Some(input.category_id),
        extra_category_ids: distinct(&input.extra_category_ids, Some(input.category_id)),
        tag_ids: distinct(&input.tag_ids, None),
        date: input.date,
        note: input.note,
        ..NewTransaction::default()
    };
    insert_once(conn, scope, row).await
}

/// A move to or from crypto. The flag is false when the same id was posted before with the same body.
pub async fn create_crypto_move(
    conn: &mut Conn,
    scope: Scope,
    input: CryptoMoveCreate,
) -> Res<(TransactionView, bool)> {
    let row = NewTransaction {
        id: input.id,
        account_id: input.account_id,
        amount_minor: signed_amount(&input.direction, &input.amount)?,
        kind: input.direction,
        date: input.date,
        note: input.note,
        ..NewTransaction::default()
    };
    insert_once(conn, scope, row).await
}

#[derive(Serialize)]
pub struct TransferPair {
    out: TransactionView,
    #[serde(rename = "in")]
    incoming: TransactionView,
}

/// What a repeated transfer POST answers: the stored pair if the body matches it, else 409. A group id another user
/// already took is not ours to answer with.
async fn replay_transfer(
    conn: &mut Conn,
    scope: Scope,
    group: Uuid,
    [out, incoming]: &[NewTransaction; 2],
) -> Res<Option<TransferPair>> {
    #[derive(FromRow)]
    struct Side {
        user_id: Uuid,
        #[sqlx(flatten)]
        view: TransactionView,
    }
    let mut sides: Vec<Side> = sqlx::query_as(sql!(
        "select user_id, {VIEW_COLUMNS} from transactions where transfer_group_id = $1 order by amount_minor"
    ))
    .bind(group)
    .fetch_all(conn)
    .await?;
    if sides.is_empty() {
        return Ok(None);
    }
    let ours = sides.iter().all(|side| side.user_id == scope.user_id);
    let same = ours
        && match &sides[..] {
            [first, second] => same_content(&first.view, out) && same_content(&second.view, incoming),
            _ => false,
        };
    match (same, sides.pop(), sides.pop()) {
        (true, Some(second), Some(first)) => Ok(Some(TransferPair { out: first.view, incoming: second.view })),
        _ => Err(ApiError::new(409, "id_conflict")),
    }
}

/// Two rows that share a transfer group, written in one database transaction. The client `id` is the group id: posting
/// the same id and body again answers with the stored pair (and false).
pub async fn create_transfer(conn: &mut Conn, scope: Scope, input: TransferCreate) -> Res<(TransferPair, bool)> {
    let group = input.id.unwrap_or_else(Uuid::new_v4);
    let side = |account_id: Uuid, amount_minor: i64| NewTransaction {
        account_id,
        kind: "transfer".into(),
        amount_minor,
        date: input.date.clone(),
        note: input.note.clone(),
        transfer_group_id: Some(group),
        ..NewTransaction::default()
    };
    let rows = [
        side(input.from_account_id, -amount_to_minor(&input.amount_out, "amountOut")?),
        side(input.to_account_id, amount_to_minor(&input.amount_in, "amountIn")?),
    ];
    let mut tx = conn.begin().await?;
    if input.id.is_some() {
        // Twin requests with the same id queue here, so the second one finds the first one's rows.
        sqlx::query("select pg_advisory_xact_lock(hashtext($1))").bind(group.to_string()).execute(&mut *tx).await?;
        if let Some(repeated) = replay_transfer(&mut tx, scope, group, &rows).await? {
            return Ok((repeated, false));
        }
    }
    let [out, incoming] = rows;
    let out = insert_transaction(&mut tx, scope, out).await?;
    let incoming = insert_transaction(&mut tx, scope, incoming).await?;
    tx.commit().await?;
    Ok((TransferPair { out, incoming }, true))
}

/// Rows newest first: by date, then by when they were entered, with money out before money in for the two sides of a
/// transfer. `currency` adds `display_minor`. A category filter finds
/// the rows that carry it as an extra category too.
pub async fn list_transactions(conn: &mut Conn, scope: Scope, query: TransactionsQuery) -> Res<Vec<TransactionView>> {
    let bounds = query.month.map(|month| (format!("{month}-01"), format!("{month}-{:02}", last_day_of_month(&month))));
    let (from, to) = bounds.unzip();
    let mut views: Vec<TransactionView> = sqlx::query_as(sql!(
        "select {VIEW_COLUMNS} from transactions
         where user_id = $1
           and ($2::date is null or date between $2::date and $3::date)
           and ($4::uuid is null or account_id = $4)
           and ($5::uuid is null or category_id = $5 or extra_category_ids @> array[$5])
           and ($6::uuid is null or tag_ids @> array[$6])
           and ($7::tx_kind is null or kind = $7::tx_kind)
         order by date desc, created_at desc, amount_minor"
    ))
    .bind(scope.user_id)
    .bind(from)
    .bind(to)
    .bind(query.account_id)
    .bind(query.category_id)
    .bind(query.tag_id)
    .bind(query.kind)
    .fetch_all(&mut *conn)
    .await?;
    add_balances_before(conn, scope, &mut views).await?;
    if let Some(display) = query.currency {
        let rates = load_rate_book(conn).await?;
        for view in &mut views {
            view.display_minor = Some(rates.convert(view.amount_minor, view.currency, display, &view.date)?);
        }
    }
    Ok(views)
}

/// Gives each correction the account's balance just before it: the opening balance plus every row of the account
/// entered earlier. Set balance books the difference against the balance of that moment, so this is the "from" of
/// its "from → to".
async fn add_balances_before(conn: &mut Conn, scope: Scope, views: &mut [TransactionView]) -> Res<()> {
    let ids: Vec<Uuid> = views.iter().filter(|view| view.kind == "correction").map(|view| view.id).collect();
    if ids.is_empty() {
        return Ok(());
    }
    let rows: Vec<(Uuid, i64)> = sqlx::query_as(
        "select t.id, (a.opening_balance_minor + coalesce((select sum(t2.amount_minor) from transactions t2
           where t2.account_id = t.account_id and t2.created_at < t.created_at), 0))::bigint
         from transactions t join accounts a on a.id = t.account_id
         where t.user_id = $1 and t.id = any($2)",
    )
    .bind(scope.user_id)
    .bind(&ids)
    .fetch_all(conn)
    .await?;
    let before: HashMap<Uuid, i64> = rows.into_iter().collect();
    for view in views {
        view.balance_before_minor = before.get(&view.id).copied();
    }
    Ok(())
}

/// Edits an expense, income, correction or crypto move. The amount arrives positive and keeps the row's sign: fixed by
/// the kind for expense, income and crypto moves, and the existing sign for a correction (the patch takes positive
/// amounts only). Transfers cannot be edited.
pub async fn patch_transaction(
    conn: &mut Conn,
    scope: Scope,
    id: Uuid,
    patch: TransactionPatch,
) -> Res<TransactionView> {
    let existing = find(conn, scope, id).await?.ok_or_else(ApiError::not_found)?;
    let kind = existing.kind.as_str();
    if kind == "transfer" {
        return Err(ApiError::new(400, "edit_transfer"));
    }
    let amount = match &patch.amount {
        None => None,
        Some(amount) => {
            let minor = amount_to_minor(amount, "amount")?;
            let negative = if kind == "correction" { existing.amount_minor < 0 } else { is_negative(kind) };
            Some(if negative { -minor } else { minor })
        }
    };
    let (mut extras, mut tags) = (None, None);
    if patch.category_id.is_some() || patch.extra_category_ids.is_some() || patch.tag_ids.is_some() {
        if kind != "expense" && kind != "income" {
            return Err(ApiError::new(400, "category_kind_mismatch"));
        }
        if patch.category_id.is_some() {
            require_category_of_kind(conn, scope, patch.category_id, kind).await?;
        }
        // A new main category leaves the extras; new extras are checked like the main one.
        let main = patch.category_id.or(existing.category_id);
        let wanted = distinct(patch.extra_category_ids.as_ref().unwrap_or(&existing.extra_category_ids), main);
        if patch.extra_category_ids.is_some() {
            require_categories_of_kind(conn, scope, &wanted, kind).await?;
        }
        extras = Some(wanted);
        if let Some(wanted) = &patch.tag_ids {
            let wanted = distinct(wanted, None);
            require_tags(conn, scope, &wanted).await?;
            tags = Some(wanted);
        }
    }
    let original = patch.original_amount.as_ref().map(Option::as_deref);
    let original_minor = optional_amount_to_minor(original.flatten(), "originalAmount")?;
    Ok(sqlx::query_as(sql!(
        "update transactions set amount_minor = coalesce($3, amount_minor), category_id = coalesce($4, category_id),
           extra_category_ids = coalesce($5, extra_category_ids), tag_ids = coalesce($6, tag_ids),
           date = coalesce($7::date, date), note = coalesce($8, note),
           original_amount_minor = case when $9 then $10 else original_amount_minor end,
           original_currency = case when $9 then $11 else original_currency end
         where id = $1 and user_id = $2 returning {VIEW_COLUMNS}"
    ))
    .bind(id)
    .bind(scope.user_id)
    .bind(amount)
    .bind(patch.category_id)
    .bind(extras)
    .bind(tags)
    .bind(patch.date)
    .bind(patch.note)
    .bind(original.is_some())
    .bind(original_minor)
    .bind(patch.original_currency.flatten())
    .fetch_one(conn)
    .await?)
}

/// Deletes a row; a transfer row takes the other side of its group with it.
pub async fn delete_transaction(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<()> {
    let deleted = sqlx::query(
        "delete from transactions where user_id = $2 and (id = $1 or transfer_group_id =
           (select transfer_group_id from transactions where id = $1 and user_id = $2))",
    )
    .bind(id)
    .bind(scope.user_id)
    .execute(conn)
    .await?;
    if deleted.rows_affected() == 0 { Err(ApiError::not_found()) } else { Ok(()) }
}
