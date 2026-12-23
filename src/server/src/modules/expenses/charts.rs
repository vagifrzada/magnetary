//! Pure chart builders. The service hands each one the points it needs; `in_month` are the month's points up to
//! `as_of`.

use std::collections::{HashMap, HashSet};

use serde::Serialize;
use uuid::Uuid;

use super::limits::{Counted, Spending, compute_limits};
use super::pace::{Pace, day_of, spending_pace};
use crate::collate;
use crate::errors::Res;
use crate::modules::money::public::{CategoryView, ExpenseRow, RateBook};
use crate::shared::dates::{iso_weekday, last_day_of_month, month_of, months_back, same_day_last_month};
use crate::shared::money::{Currency, LimitState, round_half_away_from_zero};
use crate::shared::schedules::PeriodState;
use crate::shared::text::js_trim;

/// An expense with its amount in the display currency, converted at the expense's own date.
#[derive(Clone, Copy, Debug)]
pub struct SpendPoint<'a> {
    pub row: &'a ExpenseRow,
    pub minor: i64,
}

pub fn to_spend_points<'a>(
    rows: impl IntoIterator<Item = &'a ExpenseRow>,
    rates: &RateBook,
    currency: Currency,
) -> Res<Vec<SpendPoint<'a>>> {
    let point = |row: &'a ExpenseRow| {
        Ok(SpendPoint { row, minor: rates.convert(row.amount_minor, row.currency, currency, &row.date)? })
    };
    rows.into_iter().map(point).collect()
}

fn sum_where(points: &[SpendPoint], counts: impl Fn(&ExpenseRow) -> bool) -> i64 {
    points.iter().filter(|point| counts(point.row)).map(|point| point.minor).sum()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaceChart {
    pub spent_minor: i64,
    /// Running totals, one per day through `as_of`.
    pub this_month: Vec<i64>,
    /// Running totals, one per day of the month before.
    pub last_month: Vec<i64>,
    /// The same day last month, or the previous month's last day for a past month.
    pub compared_to: String,
    pub last_month_to_date_minor: i64,
    /// The current month only.
    pub projected_minor: Option<i64>,
}

/// The month against the month before: running totals per day, and last month up to the same day (the whole of it for
/// a past month, whose `as_of` is its last day). `points` cover this month and the one before; the projection is the
/// current month's only.
pub fn pace_chart(points: &[SpendPoint], month: &str, as_of: &str, state: PeriodState) -> PaceChart {
    assert_eq!(month_of(as_of), month, "pace_chart: as_of must be in its month, so two months are never mixed");
    let Pace { spent_minor, projected_minor, this_month, last_month } =
        spending_pace(points.iter().map(|point| (point.row.date.as_str(), point.minor)), as_of);
    let current = state == PeriodState::Current;
    let previous = &months_back(month, 2)[0];
    let compared_to =
        if current { same_day_last_month(as_of) } else { format!("{previous}-{}", last_day_of_month(previous)) };
    PaceChart {
        spent_minor,
        this_month,
        last_month,
        last_month_to_date_minor: sum_where(points, |row| month_of(&row.date) == previous && row.date <= compared_to),
        compared_to,
        projected_minor: current.then_some(projected_minor),
    }
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategorySlice {
    pub category_id: Option<Uuid>,
    pub name: String,
    pub spent_minor: i64,
    pub over: bool,
}

/// Spending by category, largest first (ties by name); a category with a limit is `over` once it reaches it.
pub fn category_chart(
    in_month: &[SpendPoint],
    categories: &[CategoryView],
    rates: &RateBook,
) -> Res<Vec<CategorySlice>> {
    let expenses: Vec<Counted> = in_month.iter().filter_map(|point| Counted::expense(point.row)).collect();
    let limits = compute_limits(categories, Spending { expenses: &expenses, ..Default::default() }, rates)?;
    let over: HashSet<Uuid> =
        limits.iter().filter(|limit| limit.state == LimitState::Over).map(|limit| limit.category_id).collect();

    // In the order the categories first appear, which is what a full tie keeps.
    let mut spent: Vec<(Option<Uuid>, i64)> = vec![];
    for SpendPoint { row, minor } in in_month {
        match spent.iter_mut().find(|(category_id, _)| *category_id == row.category_id) {
            Some((_, total)) => *total += minor,
            None => spent.push((row.category_id, *minor)),
        }
    }
    let name_of = |id: Uuid| categories.iter().find(|category| category.id == id).map(|category| category.name.clone());
    let mut slices: Vec<CategorySlice> = spent
        .into_iter()
        .filter(|(_, spent_minor)| *spent_minor > 0)
        .map(|(category_id, spent_minor)| CategorySlice {
            category_id,
            name: category_id.and_then(name_of).unwrap_or_else(|| "Uncategorized".into()),
            spent_minor,
            over: category_id.is_some_and(|id| over.contains(&id)),
        })
        .collect();
    slices.sort_by(|a, b| b.spent_minor.cmp(&a.spent_minor).then_with(|| collate::compare(&a.name, &b.name)));
    Ok(slices)
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthTotal {
    pub month: String,
    pub spent_minor: i64,
}

/// One total per month of `months`, in that order.
pub fn months_chart(points: &[SpendPoint], months: &[String]) -> Vec<MonthTotal> {
    let total = |month: &String| MonthTotal {
        month: month.clone(),
        spent_minor: sum_where(points, |row| month_of(&row.date) == month),
    };
    months.iter().map(total).collect()
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Costliest {
    /// ISO: 1 for Monday … 7 for Sunday.
    pub weekday: u32,
    pub average_minor: i64,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct CalendarChart {
    /// `days[i]` is day `i + 1`, through `as_of`.
    pub days: Vec<i64>,
    pub costliest: Option<Costliest>,
}

/// A total per day of `month` through `as_of`, and the weekday that costs most on average over those days.
pub fn calendar_chart(in_month: &[SpendPoint], month: &str, as_of: &str) -> CalendarChart {
    let mut days = vec![0; day_of(as_of)];
    for SpendPoint { row, minor } in in_month {
        if month_of(&row.date) == month
            && let Some(day) = days.get_mut(day_of(&row.date) - 1)
        {
            *day += minor;
        }
    }

    // The total and the number of days of each weekday, Monday first.
    let mut totals = [(0, 0); 7];
    for (index, minor) in days.iter().enumerate() {
        let weekday = iso_weekday(&format!("{month}-{:02}", index + 1));
        let (total, count) = &mut totals[weekday as usize - 1];
        *total += minor;
        *count += 1;
    }
    // The highest average wins; comparing minor × count keeps the tie exact, and a tie goes to the earlier weekday.
    let mut best: Option<(u32, i64, i64)> = None;
    for (weekday, (minor, count)) in (1..).zip(totals) {
        if minor != 0 && best.is_none_or(|(_, best_minor, best_count)| minor * best_count > best_minor * count) {
            best = Some((weekday, minor, count));
        }
    }
    let costliest = best.map(|(weekday, minor, count)| Costliest {
        weekday,
        average_minor: round_half_away_from_zero(minor as f64 / count as f64),
    });
    CalendarChart { days, costliest }
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillsSplit {
    pub bills_minor: i64,
    pub other_minor: i64,
}

/// What the month's bill payments cost, and everything else.
pub fn bills_split(in_month: &[SpendPoint]) -> BillsSplit {
    BillsSplit {
        bills_minor: sum_where(in_month, |row| row.month_bill_id.is_some()),
        other_minor: sum_where(in_month, |row| row.month_bill_id.is_none()),
    }
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IncomeMonth {
    pub month: String,
    pub income_minor: i64,
    pub spent_minor: i64,
}

/// Income beside spending for each month of `months`; `income` is dates with amounts already in the display currency.
pub fn income_chart(points: &[SpendPoint], income: &[(String, i64)], months: &[String]) -> Vec<IncomeMonth> {
    months_chart(points, months)
        .into_iter()
        .map(|MonthTotal { month, spent_minor }| IncomeMonth {
            income_minor: income.iter().filter(|(date, _)| month_of(date) == month).map(|(_, minor)| minor).sum(),
            month,
            spent_minor,
        })
        .collect()
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BigExpense {
    pub transaction_id: Uuid,
    pub title: String,
    pub category_name: Option<String>,
    pub date: String,
    pub account_name: String,
    /// In the display currency.
    pub amount_minor: i64,
    /// The account's own amount.
    pub native_minor: i64,
    pub native_currency: Currency,
}

/// The five largest expenses: larger first, then the later date, then the smaller id.
pub fn biggest_expenses(
    in_month: &[SpendPoint],
    categories: &[CategoryView],
    account_names: &HashMap<Uuid, String>,
) -> Vec<BigExpense> {
    let mut points = in_month.to_vec();
    points.sort_by(|a, b| {
        b.minor.cmp(&a.minor).then_with(|| b.row.date.cmp(&a.row.date)).then_with(|| a.row.id.cmp(&b.row.id))
    });
    points
        .into_iter()
        .take(5)
        .map(|SpendPoint { row, minor }| {
            let category = categories.iter().find(|category| Some(category.id) == row.category_id);
            let category_name = category.map(|category| category.name.clone());
            let title = match js_trim(&row.note) {
                "" => category_name.clone().unwrap_or_else(|| "Expense".into()),
                note => note.to_string(),
            };
            BigExpense {
                transaction_id: row.id,
                title,
                category_name,
                date: row.date.clone(),
                account_name: account_names.get(&row.account_id).cloned().unwrap_or_default(),
                amount_minor: minor,
                native_minor: row.amount_minor,
                native_currency: row.currency,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::money::public::RateRow;

    const USD: Uuid = Uuid::from_u128(100);
    const FOOD: Uuid = Uuid::from_u128(1);
    const SHOP: Uuid = Uuid::from_u128(2);

    /// A dollar expense of `amount_minor` cents without a category.
    fn expense(id: u128, date: &str, amount_minor: i64) -> ExpenseRow {
        ExpenseRow {
            id: Uuid::from_u128(id),
            account_id: USD,
            category_id: None,
            amount_minor,
            currency: Currency::Usd,
            date: date.into(),
            note: String::new(),
            bill_id: None,
            month_bill_id: None,
        }
    }

    fn expenses(rows: &[(&str, i64)]) -> Vec<ExpenseRow> {
        (1..).zip(rows).map(|(id, (date, minor))| expense(id, date, *minor)).collect()
    }

    /// The rows as they are, in their own currency.
    fn points(rows: &[ExpenseRow]) -> Vec<SpendPoint<'_>> {
        rows.iter().map(|row| SpendPoint { row, minor: row.amount_minor }).collect()
    }

    fn rates() -> RateBook {
        RateBook::new(vec![RateRow { date: "2026-12-01".into(), code: "USD".into(), azn_per_unit: 1.7 }])
    }

    fn category(id: Uuid, name: &str, limit_minor: Option<i64>, archived: bool) -> CategoryView {
        CategoryView {
            id,
            name: name.into(),
            kind: "expense".into(),
            limit_minor,
            limit_currency: limit_minor.map(|_| Currency::Azn),
            position: 0,
            archived,
        }
    }

    #[test]
    fn the_current_month_is_paced_against_the_same_day_last_month() {
        let rows = expenses(&[
            ("2026-10-30", 777), // older than last month: never counted
            ("2026-11-02", 500),
            ("2026-11-08", 700),
            ("2026-11-09", 900), // after the same day last month
            ("2026-12-01", 1000),
            ("2026-12-03", 2000),
            ("2026-12-08", 3000),
        ]);
        let pace = pace_chart(&points(&rows), "2026-12", "2026-12-08", PeriodState::Current);
        assert_eq!(pace.this_month, [1000, 1000, 3000, 3000, 3000, 3000, 3000, 6000]);
        assert_eq!((pace.last_month.len(), pace.last_month[1], pace.last_month[29]), (30, 500, 2100));
        assert_eq!((pace.spent_minor, pace.projected_minor), (6000, Some(23250)));
        assert_eq!((pace.compared_to.as_str(), pace.last_month_to_date_minor), ("2026-11-08", 1200));
        assert_eq!(pace_chart(&[], "2026-03", "2026-03-31", PeriodState::Current).compared_to, "2026-02-28");
    }

    #[test]
    fn a_past_month_is_paced_in_full_with_no_projection() {
        let rows = expenses(&[("2026-10-01", 300), ("2026-10-31", 500), ("2026-11-30", 3000), ("2026-12-03", 999)]);
        let pace = pace_chart(&points(&rows), "2026-11", "2026-11-30", PeriodState::Past);
        assert_eq!((pace.this_month.len(), pace.last_month.len()), (30, 31));
        assert_eq!((pace.spent_minor, pace.projected_minor), (3000, None));
        assert_eq!((pace.compared_to.as_str(), pace.last_month_to_date_minor), ("2026-10-31", 800));
    }

    #[test]
    fn categories_are_ranked_and_flagged_at_their_limit() {
        let categories = [
            category(SHOP, "Shopping", Some(10200), false),
            category(FOOD, "Groceries", Some(10000), false),
            category(Uuid::from_u128(3), "Old hobby", Some(1000), true),
        ];
        let mut rows = expenses(&[
            ("2026-12-01", 1000),
            ("2026-12-02", 6000), // exactly 102 ₼
            ("2026-12-03", 5000), // 85 ₼ against 100 ₼
            ("2026-12-04", 5000),
            ("2026-12-05", 1000),
            ("2026-12-05", 0),
        ]);
        for (row, id) in rows[1..].iter_mut().zip([SHOP, FOOD, categories[2].id]) {
            row.category_id = Some(id);
        }
        rows[5].category_id = Some(Uuid::from_u128(4));
        let slices = category_chart(&points(&rows), &categories, &rates()).unwrap();
        let shown: Vec<_> = slices.iter().map(|slice| (slice.name.as_str(), slice.spent_minor, slice.over)).collect();
        let expected = [
            ("Shopping", 6000, true),
            ("Groceries", 5000, false),
            ("Old hobby", 5000, false),
            ("Uncategorized", 2000, false),
        ];
        assert_eq!(shown, expected);
    }

    #[test]
    fn months_and_income_keep_empty_months_at_zero() {
        let months: Vec<String> = ["2026-11", "2026-12", "2027-01"].map(String::from).into();
        let rows = expenses(&[("2026-10-31", 999), ("2026-12-01", 100), ("2026-12-31", 200), ("2027-01-01", 300)]);
        let income = [("2026-12-31", 1000), ("2027-01-01", 4000), ("2027-02-01", 9)].map(|(d, m)| (d.to_string(), m));
        let chart = income_chart(&points(&rows), &income, &months);
        let shown: Vec<_> = chart.iter().map(|month| (month.income_minor, month.spent_minor)).collect();
        assert_eq!(shown, [(0, 0), (1000, 300), (4000, 300)]);
    }

    #[test]
    fn the_costliest_weekday_has_the_highest_exact_average() {
        let costliest = |rows: &[(&str, i64)], as_of: &str| {
            let rows = expenses(rows);
            calendar_chart(&points(&rows), &as_of[..7], as_of).costliest.map(|c| (c.weekday, c.average_minor))
        };
        // Tuesdays Dec 1 and 8, Wednesday Dec 2, Thursday Dec 3, Sunday Dec 6.
        assert_eq!(costliest(&[("2026-12-01", 1), ("2026-12-08", 2)], "2026-12-08"), Some((2, 2)));
        assert_eq!(costliest(&[("2026-12-01", 1), ("2026-12-08", 2), ("2026-12-02", 2)], "2026-12-08"), Some((3, 2)));
        assert_eq!(costliest(&[("2026-12-02", 700), ("2026-12-03", 700)], "2026-12-07"), Some((3, 700)));
        assert_eq!(costliest(&[("2026-12-06", 900)], "2026-12-08"), Some((7, 900)));
        assert_eq!(costliest(&[], "2027-01-01"), None);
        let rows = expenses(&[("2026-12-05", 100), ("2026-12-09", 900), ("2026-11-30", 800)]);
        assert_eq!(calendar_chart(&points(&rows), "2026-12", "2026-12-08").days, [0, 0, 0, 0, 100, 0, 0, 0]);
    }

    #[test]
    fn only_a_paid_month_row_counts_as_bills() {
        let mut rows = expenses(&[("2026-12-01", 10000), ("2026-12-03", 4000), ("2026-12-04", 1000)]);
        rows[0].month_bill_id = Some(Uuid::from_u128(7));
        rows[2].bill_id = Some(Uuid::from_u128(8));
        assert_eq!(bills_split(&points(&rows)), BillsSplit { bills_minor: 10000, other_minor: 5000 });
    }

    #[test]
    fn the_biggest_expenses_break_ties_by_date_then_id() {
        let mut rows = expenses(&[
            ("2026-12-02", 500),
            ("2026-12-02", 500),
            ("2026-12-03", 500),
            ("2026-12-04", 34000),
            ("2026-12-05", 100),
            ("2026-12-06", 200),
        ]);
        rows[3].currency = Currency::Azn;
        rows[3].note = " Headphones ".into();
        rows[2].category_id = Some(FOOD);
        let in_month = to_spend_points(&rows, &rates(), Currency::Usd).unwrap();
        let names = HashMap::from([(USD, "Cash USD".to_string())]);
        let biggest = biggest_expenses(&in_month, &[category(FOOD, "Groceries", None, false)], &names);
        let shown: Vec<_> = biggest.iter().map(|one| (one.transaction_id.as_u128(), one.title.as_str())).collect();
        assert_eq!(shown, [(4, "Headphones"), (3, "Groceries"), (1, "Expense"), (2, "Expense"), (6, "Expense")]);
        assert_eq!((biggest[0].amount_minor, biggest[0].native_minor), (20000, 34000));
        assert_eq!((biggest[0].category_name.as_deref(), biggest[0].account_name.as_str()), (None, "Cash USD"));
    }
}
