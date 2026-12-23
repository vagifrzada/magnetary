//! The goals of a period.

use serde::Serialize;
use sqlx::{Connection, FromRow};
use uuid::Uuid;

use super::schemas::{GoalCreate, GoalPatch, GoalReorder};
use crate::db::Conn;
use crate::errors::{ApiError, Res};
use crate::scope::Scope;
use crate::shared::money::{from_minor, to_minor};
use crate::shared::periods::{PeriodKind, next_period};
use crate::sql;

/// `moved`: copied into the next period. `carried`: a copy from the previous period.
const GOAL: &str = "id, kind, period, title, target_hundredths, unit, current_hundredths, done,
    archived_at is not null as archived, moved_from is not null as carried,
    exists (select 1 from goals copy where copy.moved_from = goals.id) as moved";

/// Target and progress are decimals stored as integer hundredths.
#[derive(Clone, Debug, PartialEq, FromRow)]
struct GoalRow {
    id: Uuid,
    kind: String,
    period: String,
    title: String,
    target_hundredths: Option<i64>,
    unit: String,
    current_hundredths: i64,
    done: bool,
    archived: bool,
    carried: bool,
    moved: bool,
}

#[derive(Debug, Serialize)]
pub struct GoalView {
    id: Uuid,
    kind: String,
    period: String,
    title: String,
    /// '2500.00'; None for a goal that is only ticked.
    target: Option<String>,
    /// So far, '1240.50'; '0.00' without a target.
    current: String,
    /// '' when none.
    unit: String,
    done: bool,
    archived: bool,
    moved: bool,
    carried: bool,
}

impl From<GoalRow> for GoalView {
    fn from(row: GoalRow) -> GoalView {
        GoalView {
            id: row.id,
            kind: row.kind,
            period: row.period,
            title: row.title,
            target: row.target_hundredths.map(from_minor),
            current: from_minor(row.current_hundredths),
            unit: row.unit,
            done: row.done,
            archived: row.archived,
            moved: row.moved,
            carried: row.carried,
        }
    }
}

fn hundredths(number: &str) -> Res<i64> {
    to_minor(number).ok_or_else(|| ApiError::other(format!("not a goal number: {number}")))
}

/// In position order.
pub async fn list_goals(
    conn: &mut Conn,
    scope: Scope,
    kind: PeriodKind,
    period: &str,
    include_archived: bool,
) -> Res<Vec<GoalView>> {
    let rows: Vec<GoalRow> = sqlx::query_as(sql!(
        "select {GOAL} from goals
         where user_id = $1 and kind = $2 and period = $3 and ($4 or archived_at is null)
         order by position, created_at, id"
    ))
    .bind(scope.user_id)
    .bind(kind.name())
    .bind(period)
    .bind(include_archived)
    .fetch_all(conn)
    .await?;
    Ok(rows.into_iter().map(GoalView::from).collect())
}

async fn find_goal(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<Option<GoalRow>> {
    Ok(sqlx::query_as(sql!("select {GOAL} from goals where user_id = $1 and id = $2"))
        .bind(scope.user_id)
        .bind(id)
        .fetch_optional(conn)
        .await?)
}

/// Puts a goal at the end of its period, after its archived goals too. The flag is false when the same id was posted
/// before with the same body.
pub async fn create_goal(conn: &mut Conn, scope: Scope, goal: GoalCreate) -> Res<(GoalView, bool)> {
    let target = goal.target.as_deref().map(hundredths).transpose()?;
    let current = goal.current.as_deref().map_or(Ok(0), hundredths)?;
    // What a repeated POST with a known id answers: the user's stored goal if the body matches it, else 409.
    let replay = |stored: GoalRow| {
        let same = stored.kind == goal.kind.name()
            && stored.period == goal.period
            && stored.title == goal.title
            && stored.target_hundredths == target
            && stored.unit == goal.unit
            && stored.current_hundredths == current;
        if same { Ok((GoalView::from(stored), false)) } else { Err(ApiError::new(409, "id_conflict")) }
    };
    if let Some(id) = goal.id
        && let Some(stored) = find_goal(conn, scope, id).await?
    {
        return replay(stored);
    }
    let inserted: Option<GoalRow> = sqlx::query_as(sql!(
        "insert into goals (id, user_id, kind, period, title, target_hundredths, unit, current_hundredths, position)
         select coalesce($1, gen_random_uuid()), $2, $3, $4, $5, $6, $7, $8, coalesce(max(position), -1) + 1
         from goals where user_id = $2 and kind = $3 and period = $4
         on conflict (id) do nothing returning {GOAL}"
    ))
    .bind(goal.id)
    .bind(scope.user_id)
    .bind(goal.kind.name())
    .bind(&goal.period)
    .bind(&goal.title)
    .bind(target)
    .bind(&goal.unit)
    .bind(current)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(row) = inserted {
        return Ok((row.into(), true));
    }
    // A twin request with the same id won the race between the check above and the insert, or another user holds the id.
    match goal.id {
        Some(id) => replay(find_goal(conn, scope, id).await?.ok_or_else(|| ApiError::new(409, "id_conflict"))?),
        None => Err(ApiError::new(409, "id_conflict")),
    }
}

/// Edits, ticks, archives or restores one goal and returns it as it is afterwards.
pub async fn patch_goal(conn: &mut Conn, scope: Scope, id: Uuid, patch: GoalPatch) -> Res<GoalView> {
    let mut tx = conn.begin().await?;
    let mut row: GoalRow = sqlx::query_as(sql!("select {GOAL} from goals where user_id = $1 and id = $2 for update"))
        .bind(scope.user_id)
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(ApiError::not_found)?;

    if row.archived {
        if patch != (GoalPatch { archived: patch.archived, ..GoalPatch::default() }) {
            return Err(ApiError::new(409, "goal_archived"));
        }
        if patch.archived == Some(false) {
            sqlx::query(
                "update goals set archived_at = null,
                        position = (select coalesce(max(position), -1) + 1 from goals
                                    where user_id = $1 and kind = $3 and period = $4 and id <> $2)
                 where user_id = $1 and id = $2",
            )
            .bind(scope.user_id)
            .bind(id)
            .bind(&row.kind)
            .bind(&row.period)
            .execute(&mut *tx)
            .await?;
            tx.commit().await?;
            row.archived = false;
        }
        return Ok(row.into());
    }

    let before = row.clone();
    if let Some(target) = &patch.target {
        row.target_hundredths = target.as_deref().map(hundredths).transpose()?;
    }
    if row.target_hundredths.is_none() {
        if patch.unit.as_deref().is_some_and(|unit| !unit.is_empty()) || patch.current.is_some() {
            return Err(ApiError::new(400, "goal_has_no_target"));
        }
        if patch.target.is_some() {
            row.unit = String::new();
            row.current_hundredths = 0;
        }
    }
    if let Some(current) = &patch.current {
        row.current_hundredths = hundredths(current)?;
    }
    // Progress that reaches the target ticks the goal, unless the patch says itself whether it is done.
    let reached = row
        .target_hundredths
        .is_some_and(|target| before.current_hundredths < target && row.current_hundredths >= target);
    row.done = patch.done.unwrap_or(row.done || reached);
    row.title = patch.title.unwrap_or(row.title);
    row.unit = patch.unit.unwrap_or(row.unit);
    row.archived = patch.archived == Some(true);
    if row == before {
        return Ok(row.into());
    }

    sqlx::query(
        "update goals set title = $3, target_hundredths = $4, unit = $5, current_hundredths = $6, done = $7,
                archived_at = case when $8 then now() end
         where user_id = $1 and id = $2",
    )
    .bind(scope.user_id)
    .bind(id)
    .bind(&row.title)
    .bind(row.target_hundredths)
    .bind(&row.unit)
    .bind(row.current_hundredths)
    .bind(row.done)
    .bind(row.archived)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(row.into())
}

/// Saves the order of a period's live goals; `ids` must be exactly those goals, each once.
pub async fn reorder_goals(conn: &mut Conn, scope: Scope, order: GoalReorder) -> Res<()> {
    let mut tx = conn.begin().await?;
    // Locked in one order, so reorders that overlap wait for each other instead of deadlocking.
    let live: Vec<Uuid> = sqlx::query_scalar(
        "select id from goals where user_id = $1 and kind = $2 and period = $3 and archived_at is null
         order by id for update",
    )
    .bind(scope.user_id)
    .bind(order.kind.name())
    .bind(&order.period)
    .fetch_all(&mut *tx)
    .await?;
    let mut wanted = order.ids.clone();
    wanted.sort_unstable();
    if wanted != live {
        return Err(ApiError::new(400, "invalid_reorder"));
    }
    sqlx::query(
        "update goals g set position = sent.at - 1
         from unnest($2::uuid[]) with ordinality as sent (id, at) where g.user_id = $1 and g.id = sent.id",
    )
    .bind(scope.user_id)
    .bind(&order.ids)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

/// Copies an unfinished goal to the end of the next period, once. The flag is false when the copy already existed.
pub async fn move_goal(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<(GoalView, bool)> {
    let row = find_goal(conn, scope, id).await?.ok_or_else(ApiError::not_found)?;
    if row.done {
        return Err(ApiError::new(409, "goal_done"));
    }
    if row.archived {
        return Err(ApiError::new(409, "goal_archived"));
    }
    let kind =
        PeriodKind::parse(&row.kind).ok_or_else(|| ApiError::other(format!("unknown goal kind {}", row.kind)))?;
    let inserted: Option<GoalRow> = sqlx::query_as(sql!(
        "insert into goals
           (user_id, kind, period, title, target_hundredths, unit, current_hundredths, moved_from, position)
         select $1, $2, $3, $4, $5, $6, $7, $8, coalesce(max(position), -1) + 1
         from goals where user_id = $1 and kind = $2 and period = $3
         on conflict (moved_from) do nothing returning {GOAL}"
    ))
    .bind(scope.user_id)
    .bind(&row.kind)
    .bind(next_period(kind, &row.period))
    .bind(&row.title)
    .bind(row.target_hundredths)
    .bind(&row.unit)
    .bind(row.current_hundredths)
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(copy) = inserted {
        return Ok((copy.into(), true));
    }
    // A copy made earlier, or by a twin request that won the insert, stays where it is.
    let copy: GoalRow = sqlx::query_as(sql!("select {GOAL} from goals where user_id = $1 and moved_from = $2"))
        .bind(scope.user_id)
        .bind(id)
        .fetch_optional(conn)
        .await?
        .ok_or_else(ApiError::not_found)?;
    Ok((copy.into(), false))
}
