//! What the person trades by: the capital, the month's target and the most to lose in a day, in USD cents.

use serde::Serialize;
use sqlx::FromRow;

use super::schemas::PlanBody;
use super::stats::DayTotal;
use crate::db::Conn;
use crate::errors::Res;
use crate::scope::Scope;
use crate::shared::money::{optional_amount_to_minor, round_half_away_from_zero};

#[derive(Clone, Debug, Default, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub capital_minor: Option<i64>,
    pub month_target_minor: Option<i64>,
    /// The fixed amount; none while the limit is a share of the balance.
    pub day_loss_limit_minor: Option<i64>,
    /// The limit as a share of the balance the day opens with, in hundredths of a percent.
    pub day_risk_bp: Option<i64>,
    /// What the balance starts from since it was last set by hand; until then it starts from the capital.
    pub balance_start_minor: Option<i64>,
}

impl Plan {
    /// What the results are added to for the balance; None while neither the balance nor the capital is known.
    pub fn balance_start(&self) -> Option<i64> {
        self.balance_start_minor.or(self.capital_minor)
    }

    /// The most to lose on a day that opens after results of `before`. A share of the balance needs one above zero.
    pub fn loss_limit(&self, before: i64) -> Option<i64> {
        let Some(share) = self.day_risk_bp else { return self.day_loss_limit_minor };
        let opening = self.balance_start()? + before;
        Some(round_half_away_from_zero(opening as f64 * share as f64 / 10_000.0)).filter(|limit| *limit > 0)
    }

    /// The limit of each of `days`, which come oldest first and follow results of `before`.
    pub fn loss_limits(&self, mut before: i64, days: &[DayTotal]) -> Vec<Option<i64>> {
        days.iter()
            .map(|day| {
                let limit = self.loss_limit(before);
                before += day.net;
                limit
            })
            .collect()
    }
}

/// Whether a day that came to `net` reached its loss limit.
pub fn past_limit(net: i64, limit: Option<i64>) -> bool {
    limit.is_some_and(|limit| net <= -limit)
}

pub async fn load_plan(conn: &mut Conn, scope: Scope) -> Res<Plan> {
    let plan: Option<Plan> = sqlx::query_as(
        "select capital_minor, month_target_minor, day_loss_limit_minor, day_risk_bp::bigint, balance_start_minor
         from trading_plans where user_id = $1",
    )
    .bind(scope.user_id)
    .fetch_optional(conn)
    .await?;
    Ok(plan.unwrap_or_default())
}

/// Saves the plan; a balance set by hand stays as it is. With a share for the daily limit, its amount is not kept.
pub async fn save_plan(conn: &mut Conn, scope: Scope, body: PlanBody) -> Res<()> {
    // A percent with two decimals is hundredths, read like cents.
    let day_risk_bp = optional_amount_to_minor(body.day_risk_percent.as_deref(), "dayRiskPercent")?;
    let day_loss_limit = body.day_loss_limit.filter(|_| day_risk_bp.is_none());
    sqlx::query(
        "insert into trading_plans (user_id, capital_minor, month_target_minor, day_loss_limit_minor, day_risk_bp)
         values ($1, $2, $3, $4, $5)
         on conflict (user_id) do update set capital_minor = excluded.capital_minor,
           month_target_minor = excluded.month_target_minor, day_loss_limit_minor = excluded.day_loss_limit_minor,
           day_risk_bp = excluded.day_risk_bp",
    )
    .bind(scope.user_id)
    .bind(optional_amount_to_minor(body.capital.as_deref(), "capital")?)
    .bind(optional_amount_to_minor(body.month_target.as_deref(), "monthTarget")?)
    .bind(optional_amount_to_minor(day_loss_limit.as_deref(), "dayLossLimit")?)
    .bind(day_risk_bp)
    .execute(conn)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_share_follows_the_balance_each_day_opens_with() {
        let day = |net| DayTotal { date: "2026-12-01".into(), net, results: 1 };
        let plan = Plan { capital_minor: Some(20_000), day_risk_bp: Some(1_000), ..Plan::default() };
        // 200 opens at 20; after −50 and +30 the next days open with 150 and 180.
        assert_eq!(plan.loss_limits(0, &[day(-5_000), day(3_000), day(0)]), [Some(2_000), Some(1_500), Some(1_800)]);
        assert_eq!(plan.loss_limit(-20_000), None);
        assert_eq!(Plan { capital_minor: None, ..plan.clone() }.loss_limit(0), None);
        let fixed = Plan { day_risk_bp: None, day_loss_limit_minor: Some(900), ..plan };
        assert_eq!(fixed.loss_limit(-20_000), Some(900));
        assert!(past_limit(-900, Some(900)) && !past_limit(-899, Some(900)) && !past_limit(-900, None));
    }
}
