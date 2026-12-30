//! The day lists' store for the list toolkit.

use sqlx::FromRow;
use sqlx::types::Json;
use uuid::Uuid;

use super::sub_items::{SubItemNode, unticked};
use crate::db::Conn;
use crate::errors::Res;
use crate::lists::{EnsureMode, Ensured, ListCandidate, PeriodListStore, due_candidates, ensure_period};
use crate::scope::Scope;
use crate::shared::dates::days_between;
use crate::shared::periods::PeriodKind;
use crate::shared::schedules::ListSchedule;

/// What a day row copies from a template item.
#[derive(Clone, Debug, FromRow)]
pub struct TemplateToDo {
    pub template_item_id: Uuid,
    pub text: String,
    #[sqlx(json)]
    pub sub_items: Vec<SubItemNode>,
}

#[derive(FromRow)]
pub struct DayCandidate {
    #[sqlx(flatten)]
    pub to_do: TemplateToDo,
    #[sqlx(json)]
    schedule: ListSchedule,
    active_from: Option<String>,
}

impl ListCandidate for DayCandidate {
    fn schedule(&self) -> &ListSchedule {
        &self.schedule
    }

    fn active_from(&self) -> Option<&str> {
        self.active_from.as_deref()
    }
}

/// Stores a day row for each template item that has none on `date` (a dropped row counts as one), after the day's
/// highest position, dropped rows included, in one statement: the unique (template_item_id, created_for) index decides
/// which of several concurrent callers stores a row. Answers how many rows this call stored.
pub async fn insert_missing_day_rows<'a>(
    conn: &mut Conn,
    scope: Scope,
    date: &str,
    to_dos: impl IntoIterator<Item = &'a TemplateToDo>,
) -> Res<u64> {
    let (mut ids, mut texts, mut sub_items) = (vec![], vec![], vec![]);
    for to_do in to_dos {
        ids.push(to_do.template_item_id);
        texts.push(to_do.text.as_str());
        sub_items.push(Json(unticked(&to_do.sub_items)));
    }
    if ids.is_empty() {
        return Ok(0);
    }
    let stored = sqlx::query(
        "insert into day_items (user_id, created_for, template_item_id, text, sub_items, position)
         select $1, $2::date, due.id, due.text, due.sub_items, last.position + due.at
         from unnest($3::uuid[], $4::text[], $5::jsonb[]) with ordinality as due (id, text, sub_items, at),
              (select coalesce(max(position), -1) as position from day_items
               where user_id = $1 and created_for = $2::date) as last
         order by due.at
         on conflict (template_item_id, created_for) do nothing",
    )
    .bind(scope.user_id)
    .bind(date)
    .bind(ids)
    .bind(texts)
    .bind(sub_items)
    .execute(conn)
    .await?;
    Ok(stored.rows_affected())
}

/// Candidates are the items and templates not archived, ordered by template (created_at, id) then item (position, id).
struct DayLists(Scope);

impl PeriodListStore for DayLists {
    type Candidate = DayCandidate;
    const KIND: PeriodKind = PeriodKind::Day;

    async fn candidates(&self, conn: &mut Conn) -> Res<Vec<DayCandidate>> {
        Ok(sqlx::query_as(
            "select i.id as template_item_id, i.text, i.sub_items, t.schedule,
                    case when t.active_from is not null then greatest(t.active_from, i.active_from) end::text
                      as active_from
             from checklist_template_items i
             join checklist_templates t on t.id = i.template_id and t.user_id = i.user_id
             where i.user_id = $1 and i.archived_at is null and i.deleted_at is null
               and t.archived_at is null and t.deleted_at is null
             order by t.created_at, t.id, i.position, i.id",
        )
        .bind(self.0.user_id)
        .fetch_all(conn)
        .await?)
    }

    async fn insert_missing(&self, conn: &mut Conn, date: &str, due: &[DayCandidate]) -> Res<u64> {
        insert_missing_day_rows(conn, self.0, date, due.iter().map(|candidate| &candidate.to_do)).await
    }
}

/// Stores the day's missing template to-dos when the day is today (or, when acting, a future day).
pub async fn ensure_day(
    conn: &mut Conn,
    scope: Scope,
    date: &str,
    today: &str,
    mode: EnsureMode,
) -> Res<Ensured<DayCandidate>> {
    ensure_period(conn, &DayLists(scope), date, today, mode).await
}

/// How far back a change made offline may still store the day it was made for.
const LATE_DAYS: i64 = 30;

/// A past day is never filled, with one exception: a to-do ticked, edited or removed on a phone that was offline
/// arrives late, and the server may have slept through its day. The day is then stored from the templates, as it would
/// have been. A day with any template row, dropped and archived ones included, was stored in its time and stays so.
pub async fn ensure_late_day(conn: &mut Conn, scope: Scope, date: &str, today: &str) -> Res<()> {
    if !(1..=LATE_DAYS).contains(&days_between(date, today)) {
        return Ok(());
    }
    let stored: bool = sqlx::query_scalar(
        "select exists (select 1 from day_items
         where user_id = $1 and created_for = $2::date and template_item_id is not null)",
    )
    .bind(scope.user_id)
    .bind(date)
    .fetch_one(&mut *conn)
    .await?;
    if stored {
        return Ok(());
    }
    let store = DayLists(scope);
    let due = due_candidates(store.candidates(conn).await?, DayLists::KIND, date);
    store.insert_missing(conn, date, &due).await?;
    Ok(())
}
