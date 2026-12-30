//! The checklist and note of one day.

use std::collections::HashSet;

use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::json;
use sqlx::Connection;
use uuid::Uuid;

use super::day_view::{DAY_ITEM, DayItemRow, DayItemView, day_view};
use super::lists::{ensure_day, ensure_late_day};
use super::schemas::DayItemPatch;
use super::sub_items::{all_done, keep_ticks, tick_all, tick_at, unticked};
use crate::clock::iso;
use crate::db::Conn;
use crate::errors::{ApiError, Res};
use crate::lists::EnsureMode;
use crate::scope::Scope;
use crate::shared::notes::NoteBody;
use crate::shared::schedules::PeriodState;
use crate::sql;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayView {
    pub date: String,
    pub items: Vec<DayItemView>,
    /// The to-dos put away with Archive checklist on this day, in their order; they show in the day's Archived fold,
    /// where they are restored or deleted for good.
    pub archived: Vec<DayItemView>,
    pub note: String,
    /// The note's last save, None when the day has no note. Offline saves send it back as `baseUpdatedAt`.
    pub note_updated_at: Option<String>,
}

/// The checklist and note of one day, as `GET /days/{date}` answers it. Reading today stores its template to-dos; a
/// future day only previews them, after its stored to-dos, except those already stored or dropped there.
pub async fn day_for(conn: &mut Conn, scope: Scope, date: &str, today: &str) -> Res<DayView> {
    let ensured = ensure_day(conn, scope, date, today, EnsureMode::Read).await?;
    // Only what the day can show: its own rows, the ones archived with it, and the one-offs still pending on it. The
    // rows of every other day stay unread, or each day kept would make this slower.
    let rows: Vec<DayItemRow> = sqlx::query_as(sql!(
        "select {DAY_ITEM} from day_items
         where user_id = $1 and (created_for = $2::date
           or (created_for < $2::date and archived_for = $2::date)
           or (created_for < $2::date and template_item_id is null and archived_for is null
               and (completed_on is null or completed_on >= $2::date)))
         order by position, created_at, id"
    ))
    .bind(scope.user_id)
    .bind(date)
    .fetch_all(&mut *conn)
    .await?;
    let note: Option<(String, DateTime<Utc>)> =
        sqlx::query_as("select body, updated_at from day_notes where user_id = $1 and date = $2::date")
            .bind(scope.user_id)
            .bind(date)
            .fetch_optional(conn)
            .await?;

    let mut items = day_view(rows.iter().filter(|row| !row.dropped && row.archived_for.is_none()), date, today);
    let archived = rows
        .iter()
        .filter(|row| !row.dropped && row.archived_for.as_deref() == Some(date))
        .map(|row| row.view_on(date))
        .collect();
    if ensured.state == PeriodState::Future {
        // Archived rows still count as stored, so a future day previews no template to-do that was archived there.
        let planned: HashSet<Uuid> =
            rows.iter().filter(|row| row.created_for == date).filter_map(|row| row.template_item_id).collect();
        let missing =
            ensured.due.into_iter().map(|due| due.to_do).filter(|due| !planned.contains(&due.template_item_id));
        items.extend(missing.map(|due| DayItemView {
            id: format!("preview:{}", due.template_item_id),
            done: false,
            carried_from: None,
            template_item_id: Some(due.template_item_id),
            preview: true,
            sub_items: unticked(&due.sub_items),
            text: due.text,
        }));
    }
    let (note, updated_at) = note.map_or((String::new(), None), |(body, at)| (body, Some(iso(at))));
    Ok(DayView { date: date.to_string(), items, archived, note, note_updated_at: updated_at })
}

/// What a repeated create with a known id answers: the stored to-do when it is the same one-off, else 409.
async fn replay(conn: &mut Conn, scope: Scope, date: &str, text: &str, id: Option<Uuid>) -> Res<Option<DayItemView>> {
    let Some(id) = id else { return Ok(None) };
    let existing: Option<DayItemRow> =
        sqlx::query_as(sql!("select {DAY_ITEM} from day_items where user_id = $1 and id = $2"))
            .bind(scope.user_id)
            .bind(id)
            .fetch_optional(conn)
            .await?;
    match existing {
        Some(row) if row.text != text || row.created_for != date || row.template_item_id.is_some() => {
            Err(ApiError::new(409, "id_conflict"))
        }
        existing => Ok(existing.map(|row| row.view())),
    }
}

/// Stores the day's template to-dos first, then adds the one-off to-do last. With a client `id`, a repeat of the same
/// request (same day and text) answers the stored to-do with `false`; an id held with other contents, or by another
/// user, is 409 `id_conflict`.
pub async fn add_one_off(
    conn: &mut Conn,
    scope: Scope,
    date: &str,
    text: &str,
    id: Option<Uuid>,
) -> Res<(DayItemView, bool)> {
    if let Some(repeated) = replay(conn, scope, date, text, id).await? {
        return Ok((repeated, false));
    }
    ensure_day(conn, scope, date, &scope.today(), EnsureMode::Act).await?;
    let row: Option<DayItemRow> = sqlx::query_as(sql!(
        "insert into day_items (id, user_id, created_for, text, position)
         select coalesce($1, gen_random_uuid()), $2, $3::date, $4, coalesce(max(position), -1) + 1
         from day_items where user_id = $2 and created_for = $3::date
         on conflict (id) do nothing returning {DAY_ITEM}"
    ))
    .bind(id)
    .bind(scope.user_id)
    .bind(date)
    .bind(text)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(row) = row {
        return Ok((row.view(), true));
    }
    // A twin request won the race, or another user holds the id.
    let twin = replay(conn, scope, date, text, id).await?.ok_or_else(|| ApiError::new(409, "id_conflict"))?;
    Ok((twin, false))
}

/// Answers the item as it looks once ticked or edited (see `DayItemRow::view`). A dropped to-do is gone. Ticking a
/// to-do ticks all its sub-items; ticking a sub-item ticks the to-do once every sub-item is ticked, and unticking one
/// unticks the to-do.
pub async fn patch_day_item(conn: &mut Conn, scope: Scope, id: Uuid, patch: DayItemPatch) -> Res<DayItemView> {
    let mut tx = conn.begin().await?;
    let mut row: DayItemRow = sqlx::query_as(sql!(
        "select {DAY_ITEM} from day_items
         where user_id = $1 and id = $2 and dropped_at is null and archived_for is null for update"
    ))
    .bind(scope.user_id)
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(ApiError::not_found)?;

    let DayItemPatch { text, sub_items, done, on, sub } = patch;
    let ticked_on = on.unwrap_or_else(|| scope.today());
    let before = row.clone();
    let touches_sub_items = sub.is_some() || sub_items.is_some();
    if let Some(text) = text {
        row.text = text;
    }
    if let Some(nodes) = sub_items {
        row.sub_items = keep_ticks(&row.sub_items, &nodes);
    }
    match (sub, done) {
        (Some(path), Some(done)) => {
            if !tick_at(&mut row.sub_items, &path, done) {
                return Err(ApiError::not_found());
            }
        }
        (None, Some(done)) => {
            row.completed_on = done.then(|| ticked_on.clone());
            tick_all(&mut row.sub_items, done);
        }
        (_, None) => {}
    }
    // A to-do with sub-items is done exactly while all of them are.
    if touches_sub_items && !row.sub_items.is_empty() {
        row.completed_on = all_done(&row.sub_items).then(|| row.completed_on.take().unwrap_or(ticked_on));
    }
    // The tick's moment: kept while it stays ticked, even when the day it counts for moves.
    row.completed_at = match (&before.completed_on, &row.completed_on) {
        (None, Some(_)) => Some(scope.now()),
        (Some(_), None) => None,
        _ => row.completed_at,
    };
    if row == before {
        return Ok(row.view());
    }

    sqlx::query(
        "update day_items set text = $3, sub_items = $4, completed_on = $5::date, completed_at = $6
         where user_id = $1 and id = $2",
    )
    .bind(scope.user_id)
    .bind(id)
    .bind(&row.text)
    .bind(json!(row.sub_items))
    .bind(&row.completed_on)
    .bind(row.completed_at)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(row.view())
}

/// A template to-do is marked dropped, so its template never stores it again; a one-off to-do is deleted. A dropped
/// to-do is already gone.
pub async fn remove_day_item(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<()> {
    let dropped = sqlx::query(
        "update day_items set dropped_at = now(), archived_for = null
         where user_id = $1 and id = $2 and dropped_at is null and template_item_id is not null",
    )
    .bind(scope.user_id)
    .bind(id)
    .execute(&mut *conn)
    .await?;
    if dropped.rows_affected() > 0 {
        return Ok(());
    }
    let deleted = sqlx::query("delete from day_items where user_id = $1 and id = $2 and template_item_id is null")
        .bind(scope.user_id)
        .bind(id)
        .execute(conn)
        .await?;
    if deleted.rows_affected() == 0 { Err(ApiError::not_found()) } else { Ok(()) }
}

/// Saves the order of the day's own live to-dos; `ids` must be exactly those, each once.
pub async fn reorder_day(conn: &mut Conn, scope: Scope, date: &str, ids: &[Uuid]) -> Res<()> {
    let mut tx = conn.begin().await?;
    // The day's rows are locked first, in one order, so reorders that overlap wait for each other instead of
    // deadlocking on rows they update in different orders.
    let own: Vec<Uuid> = sqlx::query_scalar(
        "select id from day_items
         where user_id = $1 and created_for = $2::date and dropped_at is null and archived_for is null
         order by id for update",
    )
    .bind(scope.user_id)
    .bind(date)
    .fetch_all(&mut *tx)
    .await?;
    check_order(ids, own)?;
    sqlx::query(
        "update day_items d set position = sent.at - 1
         from unnest($2::uuid[]) with ordinality as sent (id, at) where d.user_id = $1 and d.id = sent.id",
    )
    .bind(scope.user_id)
    .bind(ids)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

/// 400 `invalid_reorder` unless `ids` are exactly `own`, each once.
pub fn check_order(ids: &[Uuid], mut own: Vec<Uuid>) -> Res<()> {
    let mut sent = ids.to_vec();
    sent.sort_unstable();
    own.sort_unstable();
    if sent == own { Ok(()) } else { Err(ApiError::new(400, "invalid_reorder")) }
}

/// Saves the day's note, or deletes it when the body is empty. Answers its new `updatedAt`.
pub async fn save_note(conn: &mut Conn, scope: Scope, date: &str, note: NoteBody) -> Res<Option<String>> {
    let mut tx = conn.begin().await?;
    if let Some(base) = note.base_updated_at {
        // Locked, so two saves with the same base cannot both pass the check.
        let stored: Option<(String, DateTime<Utc>)> =
            sqlx::query_as("select body, updated_at from day_notes where user_id = $1 and date = $2::date for update")
                .bind(scope.user_id)
                .bind(date)
                .fetch_optional(&mut *tx)
                .await?;
        let same = match (&stored, &base) {
            (None, None) => true,
            (Some((_, at)), Some(base)) => {
                DateTime::parse_from_rfc3339(base).is_ok_and(|base| base.timestamp_millis() == at.timestamp_millis())
            }
            _ => false,
        };
        if !same {
            let (body, at) = stored.unzip();
            let details = json!({ "body": body.unwrap_or_default(), "updatedAt": at.map(iso) });
            return Err(ApiError::with(409, "note_conflict", details));
        }
    }
    let updated_at: Option<DateTime<Utc>> = if note.body.is_empty() {
        sqlx::query("delete from day_notes where user_id = $1 and date = $2::date")
            .bind(scope.user_id)
            .bind(date)
            .execute(&mut *tx)
            .await?;
        None
    } else {
        sqlx::query_scalar(
            "insert into day_notes (user_id, date, body) values ($1, $2::date, $3)
             on conflict (user_id, date) do update set body = excluded.body, updated_at = now()
             returning updated_at",
        )
        .bind(scope.user_id)
        .bind(date)
        .bind(&note.body)
        .fetch_optional(&mut *tx)
        .await?
    };
    tx.commit().await?;
    Ok(updated_at.map(iso))
}

/// Archive checklist: every to-do the day shows (its own and the carried ones) is put away under that day. They leave
/// every day, Home and carrying; a template never stores them again (their rows still count as stored), and Fill from
/// template brings its own back.
pub async fn archive_day(conn: &mut Conn, scope: Scope, date: &str, today: &str) -> Res<()> {
    ensure_day(conn, scope, date, today, EnsureMode::Act).await?;
    let shown = day_for(conn, scope, date, today).await?.items;
    let ids: Vec<Uuid> = shown.iter().filter(|item| !item.preview).filter_map(|item| item.id.parse().ok()).collect();
    sqlx::query(
        "update day_items set archived_for = $2::date
         where user_id = $1 and id = any($3) and dropped_at is null and archived_for is null",
    )
    .bind(scope.user_id)
    .bind(date)
    .bind(ids)
    .execute(conn)
    .await?;
    Ok(())
}

/// Brings the day's archived to-dos back as they were, ticks included.
pub async fn restore_day(conn: &mut Conn, scope: Scope, date: &str) -> Res<()> {
    sqlx::query(
        "update day_items set archived_for = null
         where user_id = $1 and archived_for = $2::date and dropped_at is null",
    )
    .bind(scope.user_id)
    .bind(date)
    .execute(conn)
    .await?;
    Ok(())
}

/// Deletes the day's archived to-dos for good, as the trash on a row would: a template's to-do is marked dropped, so its
/// template never stores it again; a one-off to-do is deleted.
pub async fn delete_archived(conn: &mut Conn, scope: Scope, date: &str) -> Res<()> {
    let mut tx = conn.begin().await?;
    for statement in [
        "update day_items set dropped_at = now(), archived_for = null
         where user_id = $1 and archived_for = $2::date and dropped_at is null and template_item_id is not null",
        "delete from day_items
         where user_id = $1 and archived_for = $2::date and dropped_at is null and template_item_id is null",
    ] {
        sqlx::query(statement).bind(scope.user_id).bind(date).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(())
}

/// The id of the day's stored to-do for a template item, storing the day first: this is how a preview is ticked or
/// removed. A day the server slept through is stored too (`ensure_late_day`). 404 when the item is not planned that day,
/// or was dropped from it.
pub async fn stored_template_row(conn: &mut Conn, scope: Scope, date: &str, template_item_id: Uuid) -> Res<Uuid> {
    let today = scope.today();
    ensure_day(conn, scope, date, &today, EnsureMode::Act).await?;
    ensure_late_day(conn, scope, date, &today).await?;
    sqlx::query_scalar(
        "select id from day_items
         where user_id = $1 and created_for = $2::date and template_item_id = $3
           and dropped_at is null and archived_for is null",
    )
    .bind(scope.user_id)
    .bind(date)
    .bind(template_item_id)
    .fetch_optional(conn)
    .await?
    .ok_or_else(ApiError::not_found)
}
