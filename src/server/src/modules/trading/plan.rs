//! What the person trades by: the capital, the month's target and the most to lose in a day, in USD cents.

use serde::Serialize;
use sqlx::FromRow;

use super::schemas::PlanBody;
use crate::db::Conn;
use crate::errors::Res;
use crate::scope::Scope;
use crate::shared::money::optional_amount_to_minor;

#[derive(Clone, Debug, Default, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub capital_minor: Option<i64>,
    pub month_target_minor: Option<i64>,
    pub day_loss_limit_minor: Option<i64>,
}

impl Plan {
    /// Whether a day that came to `net` reached the daily loss limit.
    pub fn past_limit(&self, net: i64) -> bool {
        self.day_loss_limit_minor.is_some_and(|limit| net <= -limit)
    }
}

pub async fn load_plan(conn: &mut Conn, scope: Scope) -> Res<Plan> {
    let plan: Option<Plan> = sqlx::query_as(
        "select capital_minor, month_target_minor, day_loss_limit_minor from trading_plans where user_id = $1",
    )
    .bind(scope.user_id)
    .fetch_optional(conn)
    .await?;
    Ok(plan.unwrap_or_default())
}

pub async fn save_plan(conn: &mut Conn, scope: Scope, body: PlanBody) -> Res<Plan> {
    let plan = Plan {
        capital_minor: optional_amount_to_minor(body.capital.as_deref(), "capital")?,
        month_target_minor: optional_amount_to_minor(body.month_target.as_deref(), "monthTarget")?,
        day_loss_limit_minor: optional_amount_to_minor(body.day_loss_limit.as_deref(), "dayLossLimit")?,
    };
    sqlx::query(
        "insert into trading_plans (user_id, capital_minor, month_target_minor, day_loss_limit_minor)
         values ($1, $2, $3, $4)
         on conflict (user_id) do update set capital_minor = excluded.capital_minor,
           month_target_minor = excluded.month_target_minor, day_loss_limit_minor = excluded.day_loss_limit_minor",
    )
    .bind(scope.user_id)
    .bind(plan.capital_minor)
    .bind(plan.month_target_minor)
    .bind(plan.day_loss_limit_minor)
    .execute(conn)
    .await?;
    Ok(plan)
}
