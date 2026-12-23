//! Every analytics chart of one month in one answer (/analytics).

use axum::extract::State;
use axum::response::Response;
use serde::Serialize;

use super::charts::{
    BigExpense, BillsSplit, CalendarChart, CategorySlice, IncomeMonth, MonthTotal, PaceChart, SpendPoint,
    biggest_expenses, bills_split, calendar_chart, category_chart, income_chart, months_chart, pace_chart,
    to_spend_points,
};
use super::schemas::{ANALYTICS_QUERY, AnalyticsQuery};
use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::modules::money::public::{
    account_names, expenses_between, income_between, list_category_views, load_rate_book,
};
use crate::scope::Scope;
use crate::shared::dates::{last_day_of_month, month_of, months_back};
use crate::shared::money::Currency;
use crate::shared::schedules::PeriodState;
use crate::web::{Query, ok};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AnalyticsView {
    month: String,
    currency: Currency,
    state: PeriodState,
    as_of: String,
    pace: PaceChart,
    /// Largest first, zero left out.
    categories: Vec<CategorySlice>,
    /// Six, oldest first, ending with `month`.
    months: Vec<MonthTotal>,
    calendar: CalendarChart,
    bills: BillsSplit,
    /// Three, oldest first.
    income: Vec<IncomeMonth>,
    /// Up to five.
    biggest: Vec<BigExpense>,
}

/// Every analytics chart for `month` in `currency`. The month counts through `as_of`: `today` for the current month,
/// its last day for a past one, so a row dated later is in no chart until its day. Months after the current one are
/// refused.
async fn analytics_for(
    conn: &mut Conn,
    scope: Scope,
    month: String,
    today: &str,
    currency: Currency,
) -> Res<AnalyticsView> {
    let current = month_of(today);
    if month.as_str() > current {
        return Err(ApiError::new(400, "month_in_future"));
    }
    let state = if month == current { PeriodState::Current } else { PeriodState::Past };
    let month_end = |month: &str| format!("{month}-{}", last_day_of_month(month));
    let as_of = if state == PeriodState::Current { today.to_string() } else { month_end(&month) };

    // The three months of income end before the current month, whose income is still coming in.
    let months = months_back(&month, 6);
    let income_months = months_back(if state == PeriodState::Current { &months[4] } else { &month }, 3);

    let rates = load_rate_book(conn).await?;
    let rows = expenses_between(conn, scope, &format!("{}-01", months[0]), &as_of).await?;
    let points = to_spend_points(&rows, &rates, currency)?;
    let income = income_between(conn, scope, &format!("{}-01", income_months[0]), &month_end(&income_months[2]))
        .await?
        .into_iter()
        .map(|row| {
            let minor = rates.convert(row.amount_minor, row.currency, currency, &row.date)?;
            Ok((row.date, minor))
        })
        .collect::<Res<Vec<_>>>()?;
    let categories = list_category_views(conn, scope).await?;

    let in_month: Vec<SpendPoint> = points.iter().filter(|point| month_of(&point.row.date) == month).copied().collect();
    Ok(AnalyticsView {
        currency,
        state,
        pace: pace_chart(&points, &month, &as_of, state),
        categories: category_chart(&in_month, &categories, &rates)?,
        months: months_chart(&points, &months),
        calendar: calendar_chart(&in_month, &month, &as_of),
        bills: bills_split(&in_month),
        income: income_chart(&points, &income, &income_months),
        biggest: biggest_expenses(&in_month, &categories, &account_names(conn, scope).await?),
        month,
        as_of,
    })
}

pub async fn read(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    let AnalyticsQuery { month, currency } = query.parse(&ANALYTICS_QUERY)?;
    let mut conn = deps.db.acquire().await?;
    ok(analytics_for(&mut conn, scope, month, &scope.today(), currency).await?)
}
