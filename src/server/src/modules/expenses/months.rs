//! A month's bills: its stored list, payments, one-off bills and the month's note (/months, /month-bills).

use std::cmp::Ordering;
use std::collections::HashSet;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::{delete, get, post, put};
use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::json;
use sqlx::{Connection, FromRow};
use uuid::Uuid;

use super::bills::{BillRow, find_bill};
use super::lists::ensure_month;
use super::schemas::{BILL_PAY, BillPay, ONE_OFF_BILL_CREATE, OneOffBillCreate};
use crate::clock::iso;
use crate::collate;
use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::lists::EnsureMode;
use crate::modules::money::public::{
    BillPayment, NewTransaction, RateBook, delete_month_bill_payment, insert_transaction, load_rate_book,
    month_bill_payments, require_category_of_kind, require_manual_account, require_open_account,
};
use crate::schema::month;
use crate::scope::Scope;
use crate::shared::dates::month_of;
use crate::shared::money::{Currency, amount_to_minor, optional_amount_to_minor};
use crate::shared::notes::{NOTE_BODY, NoteBody};
use crate::shared::periods::PeriodKind;
use crate::shared::schedules::{PeriodState, is_active_in};
use crate::web::{Body, answer, created, id_param, no_content, ok};

/// A bill's entry in one month's stored list. `bill_id` is None for a one-off.
#[derive(Clone, Debug, FromRow)]
struct MonthBillRow {
    id: Uuid,
    month: String,
    bill_id: Option<Uuid>,
    name: String,
    amount_minor: Option<i64>,
    currency: Currency,
    category_id: Uuid,
    account_id: Option<Uuid>,
    due_date: String,
    dropped: bool,
}

const MONTH_BILL_COLUMNS: &str = "id, month, bill_id, name, amount_minor, currency, category_id, account_id, \
     due_date::text, dropped_at is not null as dropped";

/// One bill of a month: a stored row, or the preview of a bill a future month will list.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthBillView {
    /// The stored row's id, or `preview:<billId>`.
    pub id: String,
    pub bill_id: Option<Uuid>,
    pub name: String,
    /// None when the amount changes from month to month; it is typed when the bill is paid.
    pub amount_minor: Option<i64>,
    pub currency: Currency,
    pub category_id: Uuid,
    pub account_id: Option<Uuid>,
    pub due_date: String,
    pub paid: Option<BillPayment>,
    pub preview: bool,
}

impl MonthBillView {
    fn stored(row: MonthBillRow, paid: Option<BillPayment>) -> MonthBillView {
        MonthBillView {
            id: row.id.to_string(),
            bill_id: row.bill_id,
            name: row.name,
            amount_minor: row.amount_minor,
            currency: row.currency,
            category_id: row.category_id,
            account_id: row.account_id,
            due_date: row.due_date,
            paid,
            preview: false,
        }
    }

    fn preview(bill: BillRow, due_date: String) -> MonthBillView {
        MonthBillView {
            id: format!("preview:{}", bill.id),
            bill_id: Some(bill.id),
            name: bill.name,
            amount_minor: bill.amount_minor,
            currency: bill.currency,
            category_id: bill.category_id,
            account_id: bill.account_id,
            due_date,
            paid: None,
            preview: true,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthView {
    pub month: String,
    pub state: PeriodState,
    pub bills: Vec<MonthBillView>,
    /// The month's markdown note; '' when there is none.
    pub note: String,
    /// Offline mode sends it back as `baseUpdatedAt`.
    pub note_updated_at: Option<String>,
}

fn by_due_date_name_id(a: &MonthBillView, b: &MonthBillView) -> Ordering {
    a.due_date.cmp(&b.due_date).then_with(|| collate::compare(&a.name, &b.name)).then_with(|| a.id.cmp(&b.id))
}

/// The bills of one month. Reading the current month stores its list; a future month only previews the bills due then
/// that have no row yet (a dropped row counts as one), and a past month shows what was stored. By due date, name and
/// id.
pub async fn month_for(conn: &mut Conn, scope: Scope, month: &str, today: &str) -> Res<MonthView> {
    let ensured = ensure_month(conn, scope, month, today, EnsureMode::Read).await?;
    let rows: Vec<MonthBillRow> =
        sqlx::query_as(crate::sql!("select {MONTH_BILL_COLUMNS} from month_bills where user_id = $1 and month = $2"))
            .bind(scope.user_id)
            .bind(month)
            .fetch_all(&mut *conn)
            .await?;
    let listed: HashSet<Uuid> = rows.iter().filter_map(|row| row.bill_id).collect();
    let kept: Vec<MonthBillRow> = rows.into_iter().filter(|row| !row.dropped).collect();
    let ids: Vec<Uuid> = kept.iter().map(|row| row.id).collect();
    let mut payments = month_bill_payments(conn, scope, &ids).await?;
    let mut bills: Vec<MonthBillView> = kept
        .into_iter()
        .map(|row| {
            let paid = payments.remove(&row.id);
            MonthBillView::stored(row, paid)
        })
        .collect();
    if ensured.state == PeriodState::Future {
        for candidate in ensured.due.into_iter().filter(|candidate| !listed.contains(&candidate.bill.id)) {
            if let Some(due_date) = candidate.due_date(month) {
                bills.push(MonthBillView::preview(candidate.bill, due_date));
            }
        }
    }
    bills.sort_by(by_due_date_name_id);
    let note = stored_note(conn, scope, month, false).await?;
    let (note, note_updated_at) = note.map(|(body, at)| (body, iso(at))).unzip();
    Ok(MonthView {
        month: month.to_string(),
        state: ensured.state,
        bills,
        note: note.unwrap_or_default(),
        note_updated_at,
    })
}

/// The id of the month's stored row for a bill, storing the month's list first: this is how a preview is paid or
/// removed. 404 when the bill is not on that month's list, or was dropped from it.
async fn stored_bill_row(conn: &mut Conn, scope: Scope, month: &str, today: &str, bill_id: Uuid) -> Res<Uuid> {
    ensure_month(conn, scope, month, today, EnsureMode::Act).await?;
    sqlx::query_scalar(
        "select id from month_bills where user_id = $1 and month = $2 and bill_id = $3 and dropped_at is null",
    )
    .bind(scope.user_id)
    .bind(month)
    .bind(bill_id)
    .fetch_optional(conn)
    .await?
    .ok_or_else(ApiError::not_found)
}

/// A row that is on its month, locked until the transaction ends; 404 for a missing or dropped one.
async fn locked_row(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<MonthBillRow> {
    sqlx::query_as(crate::sql!(
        "select {MONTH_BILL_COLUMNS} from month_bills
         where id = $1 and user_id = $2 and dropped_at is null for update"
    ))
    .bind(id)
    .bind(scope.user_id)
    .fetch_optional(conn)
    .await?
    .ok_or_else(ApiError::not_found)
}

/// Pays a row with an expense on `body.account_id`. The date defaults to today, the day it is paid; only a row of a
/// month that has already ended keeps its due date, so a late payment still counts in the bill's own month. The
/// amount defaults to the row's amount converted into the account currency on that date; `original_*` keeps the row's
/// amount whenever the currencies differ.
async fn pay_month_bill(conn: &mut Conn, scope: Scope, id: Uuid, body: BillPay, today: &str) -> Res<MonthBillView> {
    let rates = load_rate_book(conn).await?;
    let mut tx = conn.begin().await?;
    let paid = match insert_payment(&mut tx, scope, id, body, today, &rates).await {
        Ok(view) => tx.commit().await.map(|()| view).map_err(ApiError::from),
        Err(error) => Err(error),
    };
    paid.map_err(|error| if error.is_unique_violation() { ApiError::new(409, "already_paid") } else { error })
}

async fn insert_payment(
    tx: &mut Conn,
    scope: Scope,
    id: Uuid,
    body: BillPay,
    today: &str,
    rates: &RateBook,
) -> Res<MonthBillView> {
    // Locked, so a drop of the same row waits for this payment, or this one sees the drop and answers 404.
    let row = locked_row(tx, scope, id).await?;
    let account = require_open_account(tx, scope, body.account_id).await?;
    require_manual_account(&account)?;
    let ended = month_of(&row.due_date) < month_of(today);
    let date = body.date.unwrap_or_else(|| if ended { row.due_date.clone() } else { today.to_string() });
    let amount_minor = match (&body.amount, row.amount_minor) {
        (Some(amount), _) => amount_to_minor(amount, "amount")?,
        (None, Some(stored)) => rates.convert(stored, row.currency, account.currency, &date)?,
        // A bill whose amount changes every month has none stored, so the payment must say it.
        (None, None) => return Err(ApiError::new(400, "amount_required")),
    };
    let original = row.amount_minor.filter(|_| account.currency != row.currency);
    let expense = insert_transaction(
        tx,
        scope,
        NewTransaction {
            account_id: account.id,
            kind: "expense".into(),
            amount_minor: -amount_minor,
            original_amount_minor: original,
            original_currency: original.map(|_| row.currency),
            category_id: Some(row.category_id),
            date,
            note: row.name.clone(),
            bill_id: row.bill_id,
            bill_month: Some(row.month.clone()),
            month_bill_id: Some(row.id),
            ..Default::default()
        },
    )
    .await?;
    let payment = BillPayment {
        transaction_id: expense.id,
        account_id: expense.account_id,
        amount_minor: expense.amount_minor,
        currency: expense.currency,
        date: expense.date,
    };
    Ok(MonthBillView::stored(row, Some(payment)))
}

/// Deletes the expense that paid a row. 404 `not_found` for an unknown row, `not_paid` for one with no payment.
async fn unpay_month_bill(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<()> {
    // A paid row never followed its bill's edits, so a row of a later month that is unpaid now catches up in the same
    // transaction. The row stays locked, so a bill edit waits for the unpay and then follows the unpaid row itself.
    let mut tx = conn.begin().await?;
    let row = locked_row(&mut tx, scope, id).await?;
    if !delete_month_bill_payment(&mut tx, scope, id).await? {
        return Err(ApiError::new(404, "not_paid"));
    }
    let today = scope.today();
    if let Some(bill_id) = row.bill_id
        && row.month.as_str() > month_of(&today)
        && let Some(bill) = find_bill(&mut tx, scope, bill_id).await?
    {
        follow_bill_in_later_months(&mut tx, scope, &bill, &today, Some(id)).await?;
    }
    tx.commit().await?;
    Ok(())
}

/// What a repeated create with a known id answers: the stored row if the body and month match it, else 409
/// `id_conflict`. None when the body has no id or nothing is stored under it.
async fn replay_one_off(
    conn: &mut Conn,
    scope: Scope,
    month: &str,
    input: &OneOffBillCreate,
) -> Res<Option<MonthBillView>> {
    let Some(id) = input.id else { return Ok(None) };
    let row: Option<MonthBillRow> =
        sqlx::query_as(crate::sql!("select {MONTH_BILL_COLUMNS} from month_bills where id = $1 and user_id = $2"))
            .bind(id)
            .bind(scope.user_id)
            .fetch_optional(&mut *conn)
            .await?;
    let Some(row) = row else { return Ok(None) };
    let same = row.bill_id.is_none()
        && !row.dropped
        && row.month == month
        && row.name == input.name
        && row.amount_minor == optional_amount_to_minor(input.amount.as_deref(), "amount")?
        && row.currency == input.currency
        && row.category_id == input.category_id
        && row.account_id == input.account_id
        && row.due_date == input.due_date;
    if !same {
        return Err(ApiError::new(409, "id_conflict"));
    }
    let paid = month_bill_payments(conn, scope, &[row.id]).await?.remove(&row.id);
    Ok(Some(MonthBillView::stored(row, paid)))
}

/// Adds a bill that belongs to one month. 400 `not_in_month` unless the due date is in the month; the month's list is
/// stored first, even a future month's. The flag is false when the same id was posted before with the same body.
async fn add_one_off_bill(
    conn: &mut Conn,
    scope: Scope,
    month: &str,
    today: &str,
    input: OneOffBillCreate,
) -> Res<(MonthBillView, bool)> {
    if let Some(repeated) = replay_one_off(conn, scope, month, &input).await? {
        return Ok((repeated, false));
    }
    if month_of(&input.due_date) != month {
        return Err(ApiError::new(400, "not_in_month"));
    }
    require_category_of_kind(conn, scope, Some(input.category_id), "expense").await?;
    if let Some(account_id) = input.account_id {
        require_manual_account(&require_open_account(conn, scope, account_id).await?)?;
    }
    ensure_month(conn, scope, month, today, EnsureMode::Act).await?;
    let row: Option<MonthBillRow> = sqlx::query_as(crate::sql!(
        "insert into month_bills (id, user_id, month, name, amount_minor, currency, category_id, account_id, due_date)
         values (coalesce($1, gen_random_uuid()), $2, $3, $4, $5, $6, $7, $8, $9::date)
         on conflict (id) do nothing
         returning {MONTH_BILL_COLUMNS}"
    ))
    .bind(input.id)
    .bind(scope.user_id)
    .bind(month)
    .bind(&input.name)
    .bind(optional_amount_to_minor(input.amount.as_deref(), "amount")?)
    .bind(input.currency)
    .bind(input.category_id)
    .bind(input.account_id)
    .bind(&input.due_date)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(row) = row {
        return Ok((MonthBillView::stored(row, None), true));
    }
    // A twin request with the same id won the race between the check above and the insert.
    match replay_one_off(conn, scope, month, &input).await? {
        Some(twin) => Ok((twin, false)),
        None => Err(ApiError::new(409, "id_conflict")),
    }
}

/// Takes a row off its month: a one-off is deleted and a bill's row is marked dropped, so the bill never fills that
/// month again. 404 `not_found` for a missing or dropped row, 409 `bill_paid` for a paid one.
async fn remove_month_bill(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<()> {
    // The row is locked, so a payment of it either finished before the check below or waits and finds the drop.
    let mut tx = conn.begin().await?;
    let row = locked_row(&mut tx, scope, id).await?;
    if month_bill_payments(&mut tx, scope, &[id]).await?.contains_key(&id) {
        return Err(ApiError::new(409, "bill_paid"));
    }
    let removal = if row.bill_id.is_none() {
        "delete from month_bills where id = $1 and user_id = $2"
    } else {
        "update month_bills set dropped_at = now() where id = $1 and user_id = $2"
    };
    sqlx::query(removal).bind(id).bind(scope.user_id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(())
}

/// Brings a bill's change to its rows in the months after the current one that were stored early (by a payment, a
/// removal or a one-off there), so such a month follows the bill as a preview would. A row the bill no longer fills
/// (switched off, archived, or a schedule that leaves the month) is deleted, and the month the bill now falls in gets
/// it when that month is stored; any other row takes the bill's name, amount, currency, category, account and due
/// date. Paid and dropped rows, and the rows of the current and past months, keep their copies. Run it in the
/// transaction that changed the bill (`only_row` limits it to one row, as an unpay does): the rows are locked, so a
/// payment of one either finished first or waits and pays the new copy.
pub async fn follow_bill_in_later_months(
    tx: &mut Conn,
    scope: Scope,
    bill: &BillRow,
    today: &str,
    only_row: Option<Uuid>,
) -> Res<()> {
    let rows: Vec<(Uuid, String)> = sqlx::query_as(
        "select id, month from month_bills
         where user_id = $1 and bill_id = $2 and month > $3 and dropped_at is null and ($4::uuid is null or id = $4)
         order by id for update",
    )
    .bind(scope.user_id)
    .bind(bill.id)
    .bind(month_of(today))
    .bind(only_row)
    .fetch_all(&mut *tx)
    .await?;
    let ids: Vec<Uuid> = rows.iter().map(|(id, _)| *id).collect();
    let payments = month_bill_payments(tx, scope, &ids).await?;
    let schedule = bill.schedule();
    for (id, month) in rows.into_iter().filter(|(id, _)| !payments.contains_key(id)) {
        let fills = !bill.archived && is_active_in(bill.active_from.as_deref(), PeriodKind::Month, &month);
        let Some(due_date) = schedule.occurrence_in(&month).filter(|_| fills) else {
            sqlx::query("delete from month_bills where id = $1 and user_id = $2")
                .bind(id)
                .bind(scope.user_id)
                .execute(&mut *tx)
                .await?;
            continue;
        };
        sqlx::query(
            "update month_bills set name = $3, amount_minor = $4, currency = $5, category_id = $6, account_id = $7,
               due_date = $8::date
             where id = $1 and user_id = $2",
        )
        .bind(id)
        .bind(scope.user_id)
        .bind(&bill.name)
        .bind(bill.amount_minor)
        .bind(bill.currency)
        .bind(bill.category_id)
        .bind(bill.account_id)
        .bind(due_date)
        .execute(&mut *tx)
        .await?;
    }
    Ok(())
}

async fn stored_note(conn: &mut Conn, scope: Scope, month: &str, lock: bool) -> Res<Option<(String, DateTime<Utc>)>> {
    let lock = if lock { "for update" } else { "" };
    let note = sqlx::query_as(crate::sql!(
        "select body, updated_at from month_notes where user_id = $1 and month = $2 {lock}"
    ))
    .bind(scope.user_id)
    .bind(month)
    .fetch_optional(conn)
    .await?;
    Ok(note)
}

/// An empty body deletes the note; otherwise it is inserted or replaced. Never touches the month's list. With
/// `base_updated_at` (offline mode: the `updatedAt` the text was typed over, null for no note) the stored note must
/// still have that `updatedAt`, else 409 `note_conflict` with the stored note. Answers the note's new `updatedAt`,
/// None when the body was empty and the note is gone.
async fn save_month_note(conn: &mut Conn, scope: Scope, month: &str, note: NoteBody) -> Res<Option<String>> {
    let mut tx = conn.begin().await?;
    if let Some(base) = note.base_updated_at {
        let stored = stored_note(&mut tx, scope, month, true).await?;
        // The API's moments are whole milliseconds, Postgres keeps microseconds.
        let stored_at = stored.as_ref().map(|(_, at)| at.timestamp_millis());
        let unchanged = match base {
            None => stored_at.is_none(),
            Some(base) => {
                DateTime::parse_from_rfc3339(&base).is_ok_and(|base| stored_at == Some(base.timestamp_millis()))
            }
        };
        if !unchanged {
            let (body, updated_at) = stored.map(|(body, at)| (body, iso(at))).unzip();
            let details = json!({ "body": body.unwrap_or_default(), "updatedAt": updated_at });
            return Err(ApiError::with(409, "note_conflict", details));
        }
    }
    let updated_at = if note.body.is_empty() {
        sqlx::query("delete from month_notes where user_id = $1 and month = $2")
            .bind(scope.user_id)
            .bind(month)
            .execute(&mut *tx)
            .await?;
        None
    } else {
        let at: DateTime<Utc> = sqlx::query_scalar(
            "insert into month_notes (user_id, month, body) values ($1, $2, $3)
             on conflict (user_id, month) do update set body = $3, updated_at = now()
             returning updated_at",
        )
        .bind(scope.user_id)
        .bind(month)
        .bind(&note.body)
        .fetch_one(&mut *tx)
        .await?;
        Some(iso(at))
    };
    tx.commit().await?;
    Ok(updated_at)
}

/// Mounted at /api/expenses; owns /months/... and /month-bills/....
pub fn router() -> Router<Deps> {
    Router::new()
        .route("/months/{month}", get(read))
        .route("/months/{month}/bills", post(add))
        .route("/months/{month}/bills/{bill_id}", delete(remove_bill))
        .route("/months/{month}/bills/{bill_id}/pay", post(pay_bill))
        .route("/months/{month}/note", put(save_note))
        .route("/month-bills/{id}", delete(remove_row))
        .route("/month-bills/{id}/pay", post(pay_row).delete(unpay_row))
}

fn month_param(text: &str) -> Res<String> {
    month().parse(Some(&json!(text)))
}

async fn read(State(deps): State<Deps>, scope: Scope, Path(month): Path<String>) -> Res<Response> {
    let month = month_param(&month)?;
    let mut conn = deps.db.acquire().await?;
    ok(month_for(&mut conn, scope, &month, &scope.today()).await?)
}

async fn add(State(deps): State<Deps>, scope: Scope, Path(month): Path<String>, body: Body) -> Res<Response> {
    let month = month_param(&month)?;
    let input = body.parse(&ONE_OFF_BILL_CREATE)?;
    let mut conn = deps.db.acquire().await?;
    let (view, new) = add_one_off_bill(&mut conn, scope, &month, &scope.today(), input).await?;
    created(view, new)
}

/// The way to remove a preview: stores the month, then drops the bill's row from it.
async fn remove_bill(
    State(deps): State<Deps>,
    scope: Scope,
    Path((month, bill_id)): Path<(String, String)>,
) -> Res<Response> {
    let (month, bill_id) = (month_param(&month)?, id_param(&bill_id)?);
    let mut conn = deps.db.acquire().await?;
    let row = stored_bill_row(&mut conn, scope, &month, &scope.today(), bill_id).await?;
    remove_month_bill(&mut conn, scope, row).await?;
    no_content()
}

async fn save_note(State(deps): State<Deps>, scope: Scope, Path(month): Path<String>, body: Body) -> Res<Response> {
    let month = month_param(&month)?;
    let note = body.parse(&NOTE_BODY)?;
    let mut conn = deps.db.acquire().await?;
    ok(json!({ "updatedAt": save_month_note(&mut conn, scope, &month, note).await? }))
}

async fn remove_row(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    let id = id_param(&id)?;
    let mut conn = deps.db.acquire().await?;
    remove_month_bill(&mut conn, scope, id).await?;
    no_content()
}

/// The way to pay a preview: stores the month, then pays the bill's row in it.
async fn pay_bill(
    State(deps): State<Deps>,
    scope: Scope,
    Path((month, bill_id)): Path<(String, String)>,
    body: Body,
) -> Res<Response> {
    let (month, bill_id) = (month_param(&month)?, id_param(&bill_id)?);
    let payment = body.parse(&BILL_PAY)?;
    let today = scope.today();
    let mut conn = deps.db.acquire().await?;
    let row = stored_bill_row(&mut conn, scope, &month, &today, bill_id).await?;
    answer(201, pay_month_bill(&mut conn, scope, row, payment, &today).await?)
}

async fn pay_row(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, body: Body) -> Res<Response> {
    let id = id_param(&id)?;
    let payment = body.parse(&BILL_PAY)?;
    let mut conn = deps.db.acquire().await?;
    answer(201, pay_month_bill(&mut conn, scope, id, payment, &scope.today()).await?)
}

async fn unpay_row(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    let id = id_param(&id)?;
    let mut conn = deps.db.acquire().await?;
    unpay_month_bill(&mut conn, scope, id).await?;
    no_content()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_months_bills_go_by_due_date_then_name_then_id() {
        let view = |id: &str, name: &str, due_date: &str| MonthBillView {
            id: id.into(),
            bill_id: None,
            name: name.into(),
            amount_minor: None,
            currency: Currency::Azn,
            category_id: Uuid::nil(),
            account_id: None,
            due_date: due_date.into(),
            paid: None,
            preview: false,
        };
        let mut bills = [
            view("c", "Rent", "2026-12-05"),
            view("b", "Rent", "2026-12-05"),
            view("d", "Aqua", "2026-12-09"),
            view("e", "Zoo", "2026-12-01"),
            view("a", "gym", "2026-12-05"),
        ];
        bills.sort_by(by_due_date_name_id);
        assert_eq!(bills.iter().map(|bill| bill.id.as_str()).collect::<Vec<_>>(), ["e", "a", "b", "c", "d"]);
    }
}
