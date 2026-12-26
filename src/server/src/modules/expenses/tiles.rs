//! The expenses tiles of Home. Money is in the display currency: each expense converted at its own date, unpaid bills
//! at today's rate.

use futures::FutureExt;
use serde_json::{Value, json};

use super::charts::{PaceChart, pace_chart, to_spend_points};
use super::limits::{Counted, Spending, compute_limits};
use super::months::{MonthBillView, month_for};
use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::Res;
use crate::modules::money::public::{ExpenseRow, RateBook, expenses_between, list_category_views};
use crate::modules::{TileContext, TileProvider};
use crate::scope::Scope;
use crate::shared::dates::{last_day_of_month, month_of, months_back};
use crate::shared::money::Currency;
use crate::shared::periods::{PeriodKind, next_period};
use crate::shared::schedules::PeriodState;

pub const TILES: &[TileProvider] = &[
    TileProvider { id: "expenses-bills", load: |deps, context| bills_tile(deps, context).boxed() },
    TileProvider { id: "expenses-pace", load: |deps, context| pace_tile(deps, context).boxed() },
    TileProvider { id: "expenses-spent", load: |deps, context| spent_tile(deps, context).boxed() },
];

/// The month's unpaid bills and how many bills it has in all.
async fn unpaid_bills(conn: &mut Conn, scope: Scope, month: &str, today: &str) -> Res<(Vec<MonthBillView>, usize)> {
    let bills = month_for(conn, scope, month, today).await?.bills;
    let total = bills.len();
    Ok((bills.into_iter().filter(|bill| bill.paid.is_none()).collect(), total))
}

/// Each bill at today's rate; one without an amount adds nothing until it is paid.
fn counted<'a>(bills: &[MonthBillView], today: &'a str) -> Vec<Counted<'a>> {
    let count = |bill: &MonthBillView| {
        let (category_id, currency) = (bill.category_id, bill.currency);
        Some(Counted { category_id, amount_minor: bill.amount_minor?, currency, date: today })
    };
    bills.iter().filter_map(count).collect()
}

/// The month of `today` against the month before, as Analytics paces it: nothing dated after today counts.
fn current_pace(rows: &[ExpenseRow], rates: &RateBook, currency: Currency, today: &str) -> Res<PaceChart> {
    let up_to_today = rows.iter().filter(|row| row.date.as_str() <= today);
    let points = to_spend_points(up_to_today, rates, currency)?;
    Ok(pace_chart(&points, month_of(today), today, PeriodState::Current))
}

/// Whether any bill is not archived, or any stored month row is not dropped. A bill archived after its row was stored
/// still counts through that row, and so does a one-off.
async fn any_bill(conn: &mut Conn, scope: Scope) -> Res<bool> {
    let any = sqlx::query_scalar(
        "select exists (select from bills where user_id = $1 and archived_at is null)
             or exists (select from month_bills where user_id = $1 and dropped_at is null)",
    )
    .bind(scope.user_id)
    .fetch_one(conn)
    .await?;
    Ok(any)
}

async fn bills_tile(deps: Deps, ctx: TileContext) -> Res<Value> {
    let mut conn = deps.db.acquire().await?;
    let rates = ctx.rates(&mut conn).await?;
    let TileContext { today, currency, scope, .. } = ctx;
    let month = month_of(&today);
    let (due, total) = unpaid_bills(&mut conn, scope, month, &today).await?;

    // The month ahead only supplies "next": the counts and what is due stay on this month.
    let upcoming = match due.first() {
        Some(bill) => Some(bill.clone()),
        None => {
            let next_month = next_period(PeriodKind::Month, month);
            unpaid_bills(&mut conn, scope, &next_month, &today).await?.0.into_iter().next()
        }
    };

    let has_bills = any_bill(&mut conn, scope).await?;
    let mut due_minor = 0;
    for bill in counted(&due, &today) {
        due_minor += rates.convert(bill.amount_minor, bill.currency, currency, &today)?;
    }
    Ok(json!({
        "month": month,
        "paid": total - due.len(),
        "total": total,
        "hasBills": has_bills,
        "dueMinor": due_minor,
        "next": upcoming.map(|bill| {
            json!({ "name": bill.name, "dueDate": bill.due_date, "overdue": bill.due_date < today })
        }),
    }))
}

async fn pace_tile(deps: Deps, ctx: TileContext) -> Res<Value> {
    let mut conn = deps.db.acquire().await?;
    let rates = ctx.rates(&mut conn).await?;
    let TileContext { today, currency, scope, .. } = ctx;
    let month = month_of(&today);
    let from = format!("{}-01", months_back(month, 2)[0]);
    let expenses = expenses_between(&mut conn, scope, &from, &today).await?;
    let pace = current_pace(&expenses, &rates, currency, &today)?;
    Ok(json!({
        "month": month,
        "spentMinor": pace.spent_minor,
        "projectedMinor": pace.projected_minor,
        "thisMonth": pace.this_month,
        "lastMonth": pace.last_month,
    }))
}

async fn spent_tile(deps: Deps, ctx: TileContext) -> Res<Value> {
    let mut conn = deps.db.acquire().await?;
    let rates = ctx.rates(&mut conn).await?;
    let TileContext { today, currency, scope, .. } = ctx;
    let month = month_of(&today);

    // One read covers last month, for the pace, and the whole of this one, for the limits.
    let from = format!("{}-01", months_back(month, 2)[0]);
    let to = format!("{month}-{}", last_day_of_month(month));
    let rows = expenses_between(&mut conn, scope, &from, &to).await?;
    let pace = current_pace(&rows, &rates, currency, &today)?;

    // Like the total, a limit counts spending through today; what is dated later only lowers what is left.
    let in_month = rows.iter().filter(|row| month_of(&row.date) == month).filter_map(Counted::expense);
    let (expenses, planned): (Vec<_>, Vec<_>) = in_month.partition(|expense| expense.date <= today.as_str());
    let categories = list_category_views(&mut conn, scope).await?;
    let (unpaid, _) = unpaid_bills(&mut conn, scope, month, &today).await?;
    let unpaid_bills = counted(&unpaid, &today);
    let spending = Spending { expenses: &expenses, planned: &planned, unpaid_bills: &unpaid_bills };
    Ok(json!({
        "month": month,
        "totalMinor": pace.spent_minor,
        "comparedTo": pace.compared_to,
        "lastMonthToDateMinor": pace.last_month_to_date_minor,
        "limits": compute_limits(&categories, spending, &rates)?,
    }))
}
