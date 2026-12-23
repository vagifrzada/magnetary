//! Bills: the templates each month's list is filled from (/bills).

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::get;
use serde::Serialize;
use sqlx::{Connection, FromRow};
use uuid::Uuid;

use super::lists::ensure_month;
use super::months::follow_bill_in_later_months;
use super::schemas::{BILL_CREATE, BILL_PATCH, BILLS_QUERY, BillCreate, BillPatch, BillsQuery};
use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::lists::EnsureMode;
use crate::modules::money::public::{
    BillPayment, bill_payment_history, load_rate_book, require_category_of_kind, require_manual_account,
    require_open_account,
};
use crate::scope::Scope;
use crate::shared::dates::month_of;
use crate::shared::money::{Currency, optional_amount_to_minor};
use crate::shared::periods::PeriodKind;
use crate::shared::schedules::{ListSchedule, active_from_on_create, active_from_on_switch_on};
use crate::web::{Body, Query, created, id_param, ok};

#[derive(Clone, Debug, FromRow)]
pub struct BillRow {
    pub id: Uuid,
    pub name: String,
    /// None when the amount changes from month to month.
    pub amount_minor: Option<i64>,
    pub currency: Currency,
    pub category_id: Uuid,
    pub account_id: Option<Uuid>,
    cadence: String,
    due_day: i32,
    due_month: Option<i32>,
    pub active_from: Option<String>,
    pub archived: bool,
}

pub const BILL_COLUMNS: &str = "id, name, amount_minor, currency, category_id, account_id, cadence::text, due_day, \
     due_month, active_from::text, archived_at is not null as archived";

impl BillRow {
    /// The schedule a bill's three columns stand for.
    pub fn schedule(&self) -> ListSchedule {
        let day = self.due_day as u32;
        match self.due_month {
            Some(month) if self.cadence == "yearly" => ListSchedule::Yearly { month: month as u32, day },
            _ => ListSchedule::Monthly { day },
        }
    }
}

/// `cadence`, `due_day` and `due_month`; the table's checks keep them consistent.
fn schedule_columns(schedule: &ListSchedule) -> (&'static str, i32, Option<i32>) {
    match schedule {
        ListSchedule::Yearly { month, day } => ("yearly", *day as i32, Some(*month as i32)),
        ListSchedule::Monthly { day } => ("monthly", *day as i32, None),
        _ => unreachable!("the schema takes only month schedules"),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillView {
    id: Uuid,
    name: String,
    amount_minor: Option<i64>,
    currency: Currency,
    category_id: Uuid,
    account_id: Option<Uuid>,
    schedule: ListSchedule,
    on: bool,
    /// A month's first day; after today right after switching on.
    active_from: Option<String>,
    archived: bool,
    /// `amount_minor` in the display currency at today's rate, when the list was asked for with `currency`; left out
    /// for a bill with no amount or without exchange rates.
    #[serde(skip_serializing_if = "Option::is_none")]
    display_minor: Option<i64>,
}

impl From<BillRow> for BillView {
    fn from(row: BillRow) -> BillView {
        BillView {
            schedule: row.schedule(),
            id: row.id,
            name: row.name,
            amount_minor: row.amount_minor,
            currency: row.currency,
            category_id: row.category_id,
            account_id: row.account_id,
            on: row.active_from.is_some(),
            active_from: row.active_from,
            archived: row.archived,
            display_minor: None,
        }
    }
}

#[derive(Serialize)]
struct PaidMonth {
    #[serde(flatten)]
    payment: BillPayment,
    month: String,
}

#[derive(Serialize)]
struct BillDetailView {
    #[serde(flatten)]
    bill: BillView,
    payments: Vec<PaidMonth>,
}

/// The user's bill, None for an unknown id.
pub async fn find_bill(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<Option<BillRow>> {
    let row = sqlx::query_as(crate::sql!("select {BILL_COLUMNS} from bills where id = $1 and user_id = $2"))
        .bind(id)
        .bind(scope.user_id)
        .fetch_optional(conn)
        .await?;
    Ok(row)
}

/// Bills that are on first, then those that are off, each by name; archived ones only when `all`.
async fn list_bills(conn: &mut Conn, scope: Scope, all: bool, display: Option<Currency>) -> Res<Vec<BillView>> {
    let rows: Vec<BillRow> = sqlx::query_as(crate::sql!(
        "select {BILL_COLUMNS} from bills where user_id = $1 and ($2 or archived_at is null)
         order by (active_from is null), name, id"
    ))
    .bind(scope.user_id)
    .bind(all)
    .fetch_all(&mut *conn)
    .await?;
    let mut views: Vec<BillView> = rows.into_iter().map(BillView::from).collect();
    let Some(currency) = display else { return Ok(views) };
    // Bills are what is still to pay, so they convert at today's rate. Without a rate the list still answers,
    // unconverted.
    let rates = load_rate_book(conn).await?;
    let today = scope.today();
    for view in &mut views {
        let Some(amount_minor) = view.amount_minor else { continue };
        view.display_minor = match rates.convert(amount_minor, view.currency, currency, &today) {
            Ok(minor) => Some(minor),
            Err(error) if error.code() == Some("rates_missing") => None,
            Err(error) => return Err(error),
        };
    }
    Ok(views)
}

/// The bill with every month it was paid, newest month first.
async fn get_bill(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<BillDetailView> {
    let row = find_bill(conn, scope, id).await?.ok_or_else(ApiError::not_found)?;
    let history = bill_payment_history(conn, scope, id).await?;
    let payments = history.into_iter().map(|(payment, month)| PaidMonth { payment, month }).collect();
    Ok(BillDetailView { bill: row.into(), payments })
}

/// What a repeated create with a known id answers: the stored bill if the body matches it, else 409 `id_conflict`.
/// None when the body has no id or nothing is stored under it.
async fn replay_bill(conn: &mut Conn, scope: Scope, input: &BillCreate) -> Res<Option<BillView>> {
    let Some(id) = input.id else { return Ok(None) };
    let Some(row) = find_bill(conn, scope, id).await? else { return Ok(None) };
    let same = row.name == input.name
        && row.amount_minor == optional_amount_to_minor(input.amount.as_deref(), "amount")?
        && row.currency == input.currency
        && row.category_id == input.category_id
        && row.account_id == input.account_id
        && row.schedule() == input.schedule;
    if !same {
        return Err(ApiError::new(409, "id_conflict"));
    }
    Ok(Some(row.into()))
}

/// Starts this month: the month's list is stored first, then again with the new bill in it, whatever its due day. The
/// flag is false when the same id was posted before with the same body.
async fn create_bill(conn: &mut Conn, scope: Scope, today: &str, input: BillCreate) -> Res<(BillView, bool)> {
    if let Some(repeated) = replay_bill(conn, scope, &input).await? {
        return Ok((repeated, false));
    }
    require_category_of_kind(conn, scope, Some(input.category_id), "expense").await?;
    if let Some(account_id) = input.account_id {
        require_manual_account(&require_open_account(conn, scope, account_id).await?)?;
    }
    ensure_month(conn, scope, month_of(today), today, EnsureMode::Read).await?;
    let (cadence, due_day, due_month) = schedule_columns(&input.schedule);
    let row: Option<BillRow> = sqlx::query_as(crate::sql!(
        "insert into bills (id, user_id, name, amount_minor, currency, category_id, account_id, cadence, due_day,
           due_month, active_from)
         values (coalesce($1, gen_random_uuid()), $2, $3, $4, $5, $6, $7, $8::bill_cadence, $9, $10, $11::date)
         on conflict (id) do nothing
         returning {BILL_COLUMNS}"
    ))
    .bind(input.id)
    .bind(scope.user_id)
    .bind(&input.name)
    .bind(optional_amount_to_minor(input.amount.as_deref(), "amount")?)
    .bind(input.currency)
    .bind(input.category_id)
    .bind(input.account_id)
    .bind(cadence)
    .bind(due_day)
    .bind(due_month)
    .bind(active_from_on_create(PeriodKind::Month, today))
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(row) = row {
        ensure_month(conn, scope, month_of(today), today, EnsureMode::Read).await?;
        return Ok((row.into(), true));
    }
    // A twin request with the same id won the race between the check above and the insert.
    match replay_bill(conn, scope, &input).await? {
        Some(twin) => Ok((twin, false)),
        None => Err(ApiError::new(409, "id_conflict")),
    }
}

/// An archived bill takes no change but restoring. This month's list is stored before any change, so the change never
/// reaches it; the unpaid rows of later months stored early follow it (`follow_bill_in_later_months`). Switching on
/// starts next month at the earliest, and a new schedule or a restore moves a bill that is on to next month at the
/// earliest.
async fn patch_bill(conn: &mut Conn, scope: Scope, today: &str, id: Uuid, patch: BillPatch) -> Res<BillView> {
    ensure_month(conn, scope, month_of(today), today, EnsureMode::Read).await?;
    let mut tx = conn.begin().await?;
    // Not `for update`: a payment that holds one of the bill's month rows takes a key share lock on the bill for its
    // expense's foreign key, while this change waits for that row below.
    let row: BillRow = sqlx::query_as(crate::sql!(
        "select {BILL_COLUMNS} from bills where id = $1 and user_id = $2 for no key update"
    ))
    .bind(id)
    .bind(scope.user_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(ApiError::not_found)?;
    if row.archived && patch.archived != Some(false) {
        return Err(ApiError::new(409, "bill_archived"));
    }
    if let Some(category_id) = patch.category_id {
        require_category_of_kind(&mut tx, scope, Some(category_id), "expense").await?;
    }
    if let Some(Some(account_id)) = patch.account_id {
        require_manual_account(&require_open_account(&mut tx, scope, account_id).await?)?;
    }
    let amount_minor = match &patch.amount {
        Some(amount) => optional_amount_to_minor(amount.as_deref(), "amount")?,
        None => row.amount_minor,
    };

    let archived = patch.archived.unwrap_or(row.archived);
    let restored = row.archived && !archived;
    let next_month = active_from_on_switch_on(PeriodKind::Month, today);
    let mut active_from = match patch.on {
        Some(false) => None,
        Some(true) => Some(row.active_from.clone().unwrap_or_else(|| next_month.clone())),
        None => row.active_from.clone(),
    };
    let rescheduled = patch.schedule.as_ref().is_some_and(|schedule| *schedule != row.schedule());
    if rescheduled || restored {
        active_from = active_from.map(|from| from.max(next_month));
    }

    let changed = patch.name.is_some()
        || patch.amount.is_some()
        || patch.currency.is_some()
        || patch.category_id.is_some()
        || patch.account_id.is_some()
        || patch.schedule.is_some()
        || archived != row.archived
        || active_from != row.active_from;
    if !changed {
        return Ok(row.into());
    }
    let schedule = patch.schedule.unwrap_or_else(|| row.schedule());
    let (cadence, due_day, due_month) = schedule_columns(&schedule);
    let updated: BillRow = sqlx::query_as(crate::sql!(
        "update bills set name = $3, amount_minor = $4, currency = $5, category_id = $6, account_id = $7,
           cadence = $8::bill_cadence, due_day = $9, due_month = $10, active_from = $11::date,
           archived_at = case when $12 then coalesce(archived_at, now()) end
         where id = $1 and user_id = $2
         returning {BILL_COLUMNS}"
    ))
    .bind(id)
    .bind(scope.user_id)
    .bind(patch.name.unwrap_or(row.name))
    .bind(amount_minor)
    .bind(patch.currency.unwrap_or(row.currency))
    .bind(patch.category_id.unwrap_or(row.category_id))
    .bind(patch.account_id.unwrap_or(row.account_id))
    .bind(cadence)
    .bind(due_day)
    .bind(due_month)
    .bind(active_from)
    .bind(archived)
    .fetch_one(&mut *tx)
    .await?;
    follow_bill_in_later_months(&mut tx, scope, &updated, today, None).await?;
    tx.commit().await?;
    Ok(updated.into())
}

/// Mounted at /api/expenses/bills.
pub fn router() -> Router<Deps> {
    Router::new().route("/bills", get(list).post(create)).route("/bills/{id}", get(read).patch(change))
}

async fn list(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    let BillsQuery { all, currency } = query.parse(&BILLS_QUERY)?;
    let mut conn = deps.db.acquire().await?;
    ok(list_bills(&mut conn, scope, all.is_some(), currency).await?)
}

async fn read(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    let id = id_param(&id)?;
    let mut conn = deps.db.acquire().await?;
    ok(get_bill(&mut conn, scope, id).await?)
}

async fn create(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let input = body.parse(&BILL_CREATE)?;
    let mut conn = deps.db.acquire().await?;
    let (view, new) = create_bill(&mut conn, scope, &scope.today(), input).await?;
    created(view, new)
}

async fn change(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, body: Body) -> Res<Response> {
    let id = id_param(&id)?;
    let patch = body.parse(&BILL_PATCH)?;
    let mut conn = deps.db.acquire().await?;
    ok(patch_bill(&mut conn, scope, &scope.today(), id, patch).await?)
}
