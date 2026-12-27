//! Trading's tile on Home.

use futures::FutureExt;
use serde_json::{Value, json};

use super::balance::load_totals;
use super::plan::load_plan;
use super::stats::{DayMark, day_totals, shown_in};
use super::trades::trades_between;
use crate::deps::Deps;
use crate::errors::Res;
use crate::modules::{TileContext, TileProvider};
use crate::shared::periods::{PeriodKind, period_end, period_key, period_start};

pub const MONTH: TileProvider = TileProvider { id: "trading-month", load: |deps, ctx| load(deps, ctx).boxed() };

/// The balance, this month so far, today, the month's target and its days.
async fn load(deps: Deps, ctx: TileContext) -> Res<Value> {
    let month = period_key(PeriodKind::Month, &ctx.today);
    let conn = &mut *deps.db.acquire().await?;
    let (from, to) = (period_start(PeriodKind::Month, &month), period_end(PeriodKind::Month, &month));
    let days = day_totals(&trades_between(conn, ctx.scope, &from, &to).await?);
    let plan = load_plan(conn, ctx.scope).await?;
    let balance = load_totals(conn, ctx.scope).await?.balance(&plan);
    let rates = ctx.rates(conn).await?;
    let show = shown_in(&rates, ctx.currency, &ctx.today);
    let today = days.iter().find(|day| day.date == ctx.today).map(|day| show(day.net)).transpose()?;
    Ok(json!({
        "balanceMinor": balance.map(&show).transpose()?,
        "month": month,
        "netMinor": show(days.iter().map(|day| day.net).sum())?,
        "todayMinor": today,
        "greenDays": days.iter().filter(|day| day.net > 0).count(),
        "redDays": days.iter().filter(|day| day.net < 0).count(),
        "targetMinor": plan.month_target_minor.map(&show).transpose()?,
        "days": days
            .iter()
            .map(|day| Ok(DayMark { date: day.date.clone(), net_minor: show(day.net)? }))
            .collect::<Res<Vec<_>>>()?,
    }))
}
