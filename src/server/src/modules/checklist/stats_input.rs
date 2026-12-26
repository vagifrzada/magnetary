//! What the stats count, read from the database.

use chrono::{DateTime, Utc};
use sqlx::FromRow;
use sqlx::types::Json;
use uuid::Uuid;

use super::stats::{StatsHabit, StatsInput, StatsRow, StatsTemplate};
use super::sub_items::SubItemView;
use crate::db::Conn;
use crate::errors::Res;
use crate::scope::Scope;
use crate::shared::schedules::ListSchedule;

#[derive(FromRow)]
struct DayRow {
    created_for: String,
    completed_on: Option<String>,
    completed_at: Option<DateTime<Utc>>,
    template_item_id: Option<Uuid>,
    live: bool,
    #[sqlx(json)]
    sub_items: Vec<SubItemView>,
}

/// Everything the stats count, for one user: every template and item (archived and deleted ones too, which end the
/// days they count on) and every day row. Moments are read as days and minutes in the scope's zone.
pub async fn load_stats_input(conn: &mut Conn, scope: Scope) -> Res<StatsInput> {
    load(conn, scope, false).await
}

/// The same for `streak_tile` alone, without what it never reads: the one-off to-dos and when each to-do was ticked.
pub async fn load_streak_input(conn: &mut Conn, scope: Scope) -> Res<StatsInput> {
    load(conn, scope, true).await
}

async fn load(conn: &mut Conn, scope: Scope, streaks_only: bool) -> Res<StatsInput> {
    let clock = scope.clock;
    let day_of = |moment: Option<DateTime<Utc>>| moment.map(|moment| clock.day_of(moment));

    let templates: Vec<(Uuid, String, Json<ListSchedule>, Option<DateTime<Utc>>)> = sqlx::query_as(
        "select id, name, schedule, least(archived_at, deleted_at) from checklist_templates where user_id = $1",
    )
    .bind(scope.user_id)
    .fetch_all(&mut *conn)
    .await?;
    // Items are no longer archived, but rows archived before still end there.
    let habits: Vec<(Uuid, Uuid, String, i32, Option<DateTime<Utc>>)> = sqlx::query_as(
        "select id, template_id, text, position, least(archived_at, deleted_at)
         from checklist_template_items where user_id = $1 order by created_at, id",
    )
    .bind(scope.user_id)
    .fetch_all(&mut *conn)
    .await?;
    // A ticked to-do counts whole, so its sub-items are not read.
    let rows: Vec<DayRow> = sqlx::query_as(
        "select created_for::text, completed_on::text, case when not $2 then completed_at end as completed_at,
                template_item_id, case when completed_on is null then sub_items else '[]'::jsonb end as sub_items,
                dropped_at is null and archived_for is null as live
         from day_items where user_id = $1 and (not $2 or template_item_id is not null)",
    )
    .bind(scope.user_id)
    .bind(streaks_only)
    .fetch_all(conn)
    .await?;

    Ok(StatsInput {
        today: scope.today(),
        templates: templates
            .into_iter()
            .map(|(id, name, Json(schedule), ended)| StatsTemplate { id, name, schedule, ends_on: day_of(ended) })
            .collect(),
        habits: habits
            .into_iter()
            .map(|(id, template_id, text, position, ended)| StatsHabit {
                id,
                template_id,
                text,
                position,
                ends_on: day_of(ended),
            })
            .collect(),
        rows: rows
            .into_iter()
            .map(|row| StatsRow {
                created_for: row.created_for,
                completed_on: row.completed_on,
                template_item_id: row.template_item_id,
                live: row.live,
                sub_items: row.sub_items,
                ticked: row.completed_at.map(|at| (clock.day_of(at), clock.minute_of(at))),
            })
            .collect(),
    })
}
