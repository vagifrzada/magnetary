//! How much of each category's monthly limit is spent.

use serde::Serialize;
use uuid::Uuid;

use crate::errors::Res;
use crate::modules::money::public::{CategoryView, ExpenseRow, RateBook};
use crate::shared::money::{Currency, LimitState, limit_state};

/// An amount that counts toward a category's limit, positive.
#[derive(Clone, Copy, Debug)]
pub struct Counted<'a> {
    pub category_id: Uuid,
    pub amount_minor: i64,
    pub currency: Currency,
    /// The day whose rate it converts at.
    pub date: &'a str,
}

impl<'a> Counted<'a> {
    /// None for an expense without a category: it is in no limit.
    pub fn expense(row: &'a ExpenseRow) -> Option<Counted<'a>> {
        let ExpenseRow { category_id, amount_minor, currency, date, .. } = row;
        Some(Counted { category_id: (*category_id)?, amount_minor: *amount_minor, currency: *currency, date })
    }
}

/// What the limits are made from. Each expense counts at its own date and each unpaid bill at today's. `planned` are
/// expenses dated after today: like an unpaid bill they only lower `remaining_minor`, never `spent_minor`, `ratio` or
/// `state`.
#[derive(Clone, Copy, Default)]
pub struct Spending<'a> {
    pub expenses: &'a [Counted<'a>],
    pub planned: &'a [Counted<'a>],
    pub unpaid_bills: &'a [Counted<'a>],
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LimitView {
    pub category_id: Uuid,
    pub name: String,
    pub limit_minor: i64,
    pub currency: Currency,
    pub spent_minor: i64,
    pub unpaid_bills_minor: i64,
    /// limit − spent − unpaid bills; may be negative.
    pub remaining_minor: i64,
    /// spent / limit
    pub ratio: f64,
    pub state: LimitState,
}

/// One row per non-archived category that has a limit, in category order.
pub fn compute_limits(categories: &[CategoryView], spending: Spending, rates: &RateBook) -> Res<Vec<LimitView>> {
    let mut limited: Vec<(&CategoryView, i64, Currency)> = categories
        .iter()
        .filter(|category| !category.archived && ["expense", "both"].contains(&category.kind.as_str()))
        .filter_map(|category| Some((category, category.limit_minor?, category.limit_currency?)))
        .collect();
    limited.sort_by_key(|(category, ..)| category.position);
    limited
        .into_iter()
        .map(|(category, limit_minor, currency)| {
            let total = |counted: &[Counted]| -> Res<i64> {
                let own = counted.iter().filter(|one| one.category_id == category.id);
                own.map(|one| rates.convert(one.amount_minor, one.currency, currency, one.date)).sum()
            };
            let spent_minor = total(spending.expenses)?;
            let planned_minor = total(spending.planned)?;
            let unpaid_bills_minor = total(spending.unpaid_bills)?;
            let ratio = match limit_minor {
                0 if spent_minor == 0 => 0.0,
                0 => 1.0,
                limit => spent_minor as f64 / limit as f64,
            };
            Ok(LimitView {
                category_id: category.id,
                name: category.name.clone(),
                limit_minor,
                currency,
                spent_minor,
                unpaid_bills_minor,
                remaining_minor: limit_minor - spent_minor - unpaid_bills_minor - planned_minor,
                ratio,
                state: limit_state(spent_minor, limit_minor),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::money::public::RateRow;

    const TODAY: &str = "2026-12-08";

    fn rates() -> RateBook {
        let usd = |date: &str, azn_per_unit| RateRow { date: date.into(), code: "USD".into(), azn_per_unit };
        RateBook::new(vec![usd("2026-12-01", 1.7), usd("2026-12-05", 1.8), usd("2026-12-08", 2.0)])
    }

    fn category(id: u128, position: i32, limit_minor: Option<i64>, limit_currency: Currency) -> CategoryView {
        CategoryView {
            id: Uuid::from_u128(id),
            name: id.to_string(),
            kind: "expense".into(),
            limit_minor,
            limit_currency: limit_minor.map(|_| limit_currency),
            position,
            archived: false,
        }
    }

    fn counted(id: u128, amount_minor: i64, currency: Currency, date: &str) -> Counted<'_> {
        Counted { category_id: Uuid::from_u128(id), amount_minor, currency, date }
    }

    #[test]
    fn only_live_expense_categories_with_a_limit_in_their_order() {
        let mut categories: Vec<CategoryView> =
            (1..=6).map(|id| category(id, 10 - id as i32, Some(10000), Currency::Azn)).collect();
        categories[1].archived = true;
        categories[2].kind = "income".into();
        categories[3].kind = "both".into();
        categories[4].limit_minor = None;
        let limits = compute_limits(&categories, Spending::default(), &rates()).unwrap();
        assert_eq!(limits.iter().map(|limit| limit.category_id.as_u128()).collect::<Vec<_>>(), [6, 4, 1]);
        assert_eq!((limits[0].remaining_minor, limits[0].ratio, limits[0].state), (10000, 0.0, LimitState::Ok));
    }

    #[test]
    fn each_amount_converts_at_its_own_date_and_only_spending_moves_the_state() {
        let categories = [category(1, 0, Some(50000), Currency::Azn), category(2, 1, Some(20000), Currency::Usd)];
        let spending = Spending {
            expenses: &[
                counted(1, 5000, Currency::Azn, "2026-12-03"),
                counted(1, 1000, Currency::Usd, "2026-12-04"),
                counted(2, 17000, Currency::Azn, "2026-12-04"),
                counted(2, 18000, Currency::Azn, "2026-12-05"),
                counted(9, 999, Currency::Azn, "2026-12-05"),
            ],
            planned: &[counted(1, 2000, Currency::Azn, "2026-12-20"), counted(9, 9999, Currency::Azn, "2026-12-20")],
            unpaid_bills: &[counted(1, 25000, Currency::Usd, TODAY)],
        };
        let limits = compute_limits(&categories, spending, &rates()).unwrap();
        assert_eq!(
            limits[0],
            LimitView {
                category_id: Uuid::from_u128(1),
                name: "1".into(),
                limit_minor: 50000,
                currency: Currency::Azn,
                spent_minor: 6700,
                unpaid_bills_minor: 50000,
                remaining_minor: 50000 - 6700 - 50000 - 2000,
                ratio: 0.134,
                state: LimitState::Ok,
            }
        );
        assert_eq!((limits[1].spent_minor, limits[1].ratio, limits[1].state), (20000, 1.0, LimitState::Over));
    }

    #[test]
    fn a_zero_limit_is_over_once_anything_is_spent() {
        let run = |spent| {
            let expenses = [counted(1, spent, Currency::Azn, TODAY)];
            let spending = Spending { expenses: &expenses, ..Default::default() };
            let limits = compute_limits(&[category(1, 0, Some(0), Currency::Azn)], spending, &rates()).unwrap();
            (limits[0].ratio, limits[0].state)
        };
        assert_eq!(run(0), (0.0, LimitState::Ok));
        assert_eq!(run(500), (1.0, LimitState::Over));
    }
}
