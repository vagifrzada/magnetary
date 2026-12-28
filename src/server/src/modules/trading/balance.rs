//! What the trading account holds now, and what it made this week, this month and this year, in USD cents.

use sqlx::FromRow;

use super::plan::Plan;
use crate::db::Conn;
use crate::errors::Res;
use crate::scope::Scope;
use crate::shared::money::amount_to_minor;
use crate::shared::periods::{PeriodKind, period_end, period_key, period_start};

/// What every result came to after fees, and those of the periods the person's today is in.
#[derive(Debug, FromRow)]
pub struct Totals {
    total: i64,
    /// Those of the days before today.
    pub before_today: i64,
    pub week: i64,
    pub month: i64,
    pub year: i64,
}

impl Totals {
    /// Where the plan's balance starts plus every result; None while the start is not known.
    pub fn balance(&self, plan: &Plan) -> Option<i64> {
        plan.balance_start().map(|start| start + self.total)
    }

    /// What today's results came to.
    pub fn today(&self) -> i64 {
        self.total - self.before_today
    }
}

pub async fn load_totals(conn: &mut Conn, scope: Scope) -> Res<Totals> {
    let today = scope.today();
    let mut query = sqlx::query_as(
        "select coalesce(sum(net), 0)::bigint as total,
                coalesce(sum(net) filter (where date < $8::date), 0)::bigint as before_today,
                coalesce(sum(net) filter (where date between $2::date and $3::date), 0)::bigint as week,
                coalesce(sum(net) filter (where date between $4::date and $5::date), 0)::bigint as month,
                coalesce(sum(net) filter (where date between $6::date and $7::date), 0)::bigint as year
         from (select date, pnl_minor - fee_minor as net from trades where user_id = $1) results",
    )
    .bind(scope.user_id);
    for kind in [PeriodKind::Week, PeriodKind::Month, PeriodKind::Year] {
        let key = period_key(kind, &today);
        query = query.bind(period_start(kind, &key)).bind(period_end(kind, &key));
    }
    Ok(query.bind(today).fetch_one(conn).await?)
}

/// Makes the balance what the exchange shows. Only where it starts moves, so no result and no profit changes.
pub async fn set_balance(conn: &mut Conn, scope: Scope, balance: &str) -> Res<()> {
    sqlx::query(
        "insert into trading_plans (user_id, balance_start_minor)
         select $1, $2::bigint - coalesce(sum(pnl_minor - fee_minor), 0)::bigint from trades where user_id = $1
         on conflict (user_id) do update set balance_start_minor = excluded.balance_start_minor",
    )
    .bind(scope.user_id)
    .bind(amount_to_minor(balance, "balance")?)
    .execute(conn)
    .await?;
    Ok(())
}
