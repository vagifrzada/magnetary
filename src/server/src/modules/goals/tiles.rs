//! The goals' tile on Home.

use futures::FutureExt;
use serde_json::{Value, json};
use sqlx::FromRow;

use crate::deps::Deps;
use crate::errors::Res;
use crate::modules::{TileContext, TileProvider};
use crate::shared::money::from_minor;
use crate::shared::periods::{PeriodKind, period_key};

pub const WEEK: TileProvider = TileProvider { id: "goals-week", load: |deps, ctx| load(deps, ctx).boxed() };

/// floor(current × 100 / target), in integer hundredths; may pass 100.
fn goal_percent(current: i64, target: i64) -> i64 {
    current * 100 / target
}

#[derive(FromRow)]
struct TileGoal {
    kind: String,
    title: String,
    target_hundredths: Option<i64>,
    current_hundredths: i64,
    unit: String,
    done: bool,
}

/// This week's ticked count, and the unfinished goal with a target that is furthest along among this week's, this
/// month's and this year's. A tie goes to the week, then the month, then the year, then the goal's position.
async fn load(deps: Deps, ctx: TileContext) -> Res<Value> {
    let week = period_key(PeriodKind::Week, &ctx.today);
    let goals: Vec<TileGoal> = sqlx::query_as(
        "select kind, title, target_hundredths, current_hundredths, unit, done from goals
         where user_id = $1 and archived_at is null
           and ((kind = 'week' and period = $2) or (kind = 'month' and period = $3) or (kind = 'year' and period = $4))
         order by array_position(array['week', 'month', 'year'], kind), position, created_at",
    )
    .bind(ctx.scope.user_id)
    .bind(&week)
    .bind(period_key(PeriodKind::Month, &ctx.today))
    .bind(period_key(PeriodKind::Year, &ctx.today))
    .fetch_all(&deps.db)
    .await?;

    let mut furthest: Option<(i64, i64, &TileGoal)> = None;
    for goal in goals.iter().filter(|goal| !goal.done) {
        let Some(target) = goal.target_hundredths else { continue };
        let percent = goal_percent(goal.current_hundredths, target);
        if furthest.is_none_or(|(most, ..)| percent > most) {
            furthest = Some((percent, target, goal));
        }
    }
    let this_week = || goals.iter().filter(|goal| goal.kind == "week");
    Ok(json!({
        "week": week,
        "done": this_week().filter(|goal| goal.done).count(),
        "total": this_week().count(),
        "furthest": furthest.map(|(percent, target, goal)| json!({
            "title": goal.title,
            "current": from_minor(goal.current_hundredths),
            "target": from_minor(target),
            "unit": goal.unit,
            "percent": percent,
        })),
    }))
}

#[cfg(test)]
mod tests {
    use super::goal_percent;

    #[test]
    fn percents_round_down_and_may_pass_100() {
        let cases =
            [(124_050, 250_000, 49), (0, 400, 0), (1_100_000, 1_000_000, 110), (99_999_999_999, 1, 9_999_999_999_900)];
        for (current, target, percent) in cases {
            assert_eq!(goal_percent(current, target), percent);
        }
    }
}
