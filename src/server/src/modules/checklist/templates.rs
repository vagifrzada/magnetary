//! The checklist templates and their items.

use serde::Serialize;
use sqlx::types::Json;
use sqlx::{Connection, FromRow};
use uuid::Uuid;

use super::days::check_order;
use super::lists::ensure_day;
use super::schemas::{TemplateCreate, TemplateItemCreate, TemplateItemPatch, TemplatePatch};
use super::sub_items::SubItemNode;
use crate::db::Conn;
use crate::errors::{ApiError, Res};
use crate::lists::EnsureMode;
use crate::scope::Scope;
use crate::shared::dates::add_days;
use crate::shared::periods::PeriodKind;
use crate::shared::schedules::{ListSchedule, active_from_on_create, active_from_on_switch_on};
use crate::sql;

const TEMPLATE: &str = "id, name, schedule, active_from::text, archived_at is not null as archived";

#[derive(FromRow)]
struct TemplateRow {
    id: Uuid,
    name: String,
    #[sqlx(json)]
    schedule: ListSchedule,
    active_from: Option<String>,
    archived: bool,
}

const ITEM: &str = "id, text, sub_items, active_from::text, archived_at is not null as archived";

#[derive(Clone, Debug, FromRow, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateItemView {
    id: Uuid,
    text: String,
    active_from: String,
    archived: bool,
    #[sqlx(json)]
    #[serde(skip_serializing_if = "Vec::is_empty")]
    sub_items: Vec<SubItemNode>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateView {
    id: Uuid,
    name: String,
    schedule: ListSchedule,
    /// Switched on: `active_from` is set.
    on: bool,
    /// Later than today right after switching on; None while switched off.
    active_from: Option<String>,
    archived: bool,
    /// Items that are not archived.
    item_count: i64,
}

/// Items: the active ones by position, then the archived ones by position.
#[derive(Serialize)]
pub struct TemplateDetailView {
    #[serde(flatten)]
    template: TemplateView,
    items: Vec<TemplateItemView>,
}

impl TemplateRow {
    fn view(self, item_count: i64) -> TemplateView {
        TemplateView {
            id: self.id,
            name: self.name,
            schedule: self.schedule,
            on: self.active_from.is_some(),
            active_from: self.active_from,
            archived: self.archived,
            item_count,
        }
    }
}

fn id_conflict() -> ApiError {
    ApiError::new(409, "id_conflict")
}

/// Stores today's list from the templates as they are, so a change made now never rewrites it.
async fn keep_today(conn: &mut Conn, scope: Scope) -> Res<()> {
    let today = scope.today();
    ensure_day(conn, scope, &today, &today, EnsureMode::Read).await?;
    Ok(())
}

/// Locks the template row so item positions and starts change one request at a time.
async fn lock_template(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<TemplateRow> {
    sqlx::query_as(sql!(
        "select {TEMPLATE} from checklist_templates where user_id = $1 and id = $2 and deleted_at is null for update"
    ))
    .bind(scope.user_id)
    .bind(id)
    .fetch_optional(conn)
    .await?
    .ok_or_else(ApiError::not_found)
}

/// `lock_template`, refusing an archived one: it takes no change to its items.
async fn lock_live_template(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<()> {
    if lock_template(conn, scope, id).await?.archived { Err(ApiError::new(409, "template_archived")) } else { Ok(()) }
}

async fn detail_of(conn: &mut Conn, scope: Scope, row: TemplateRow) -> Res<TemplateDetailView> {
    let items: Vec<TemplateItemView> = sqlx::query_as(sql!(
        "select {ITEM} from checklist_template_items where user_id = $1 and template_id = $2 and deleted_at is null
         order by (archived_at is not null), position, created_at"
    ))
    .bind(scope.user_id)
    .bind(row.id)
    .fetch_all(conn)
    .await?;
    let live = items.iter().filter(|item| !item.archived).count();
    Ok(TemplateDetailView { template: row.view(live as i64), items })
}

/// Oldest first; archived templates only when `all`.
pub async fn list_templates(conn: &mut Conn, scope: Scope, all: bool) -> Res<Vec<TemplateView>> {
    #[derive(FromRow)]
    struct Counted {
        #[sqlx(flatten)]
        row: TemplateRow,
        item_count: i64,
    }
    let rows: Vec<Counted> = sqlx::query_as(sql!(
        "select {TEMPLATE},
                (select count(*) from checklist_template_items i
                 where i.user_id = t.user_id and i.template_id = t.id
                   and i.archived_at is null and i.deleted_at is null) as item_count
         from checklist_templates t where user_id = $1 and deleted_at is null and ($2 or archived_at is null)
         order by created_at, id"
    ))
    .bind(scope.user_id)
    .bind(all)
    .fetch_all(conn)
    .await?;
    Ok(rows.into_iter().map(|counted| counted.row.view(counted.item_count)).collect())
}

pub async fn get_template(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<TemplateDetailView> {
    let row: Option<TemplateRow> = sqlx::query_as(sql!(
        "select {TEMPLATE} from checklist_templates where user_id = $1 and id = $2 and deleted_at is null"
    ))
    .bind(scope.user_id)
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?;
    detail_of(conn, scope, row.ok_or_else(ApiError::not_found)?).await
}

/// What a repeated create with a known id answers: the stored template if the body matches it, else 409 `id_conflict`.
/// None when the body has no id or nothing of this user's is stored under it.
async fn replay_template(conn: &mut Conn, scope: Scope, body: &TemplateCreate) -> Res<Option<TemplateDetailView>> {
    let Some(id) = body.id else { return Ok(None) };
    let deleted: Option<bool> =
        sqlx::query_scalar("select deleted_at is not null from checklist_templates where user_id = $1 and id = $2")
            .bind(scope.user_id)
            .bind(id)
            .fetch_optional(&mut *conn)
            .await?;
    match deleted {
        None => return Ok(None),
        Some(true) => return Err(id_conflict()),
        Some(false) => {}
    }
    let view = get_template(conn, scope, id).await?;
    let same_items = view.items.len() == body.items.len()
        && view
            .items
            .iter()
            .zip(&body.items)
            .all(|(item, sent)| item.text == sent.text && item.sub_items == sent.sub_items);
    if view.template.name != body.name || view.template.schedule != body.schedule || !same_items {
        return Err(id_conflict());
    }
    Ok(Some(view))
}

/// None when the id is taken.
async fn insert_template(conn: &mut Conn, scope: Scope, body: &TemplateCreate) -> Res<Option<TemplateDetailView>> {
    let active_from = active_from_on_create(PeriodKind::Day, &scope.today());
    let mut tx = conn.begin().await?;
    let row: Option<TemplateRow> = sqlx::query_as(sql!(
        "insert into checklist_templates (id, user_id, name, schedule, active_from)
         values (coalesce($1, gen_random_uuid()), $2, $3, $4, $5::date)
         on conflict (id) do nothing returning {TEMPLATE}"
    ))
    .bind(body.id)
    .bind(scope.user_id)
    .bind(&body.name)
    .bind(Json(&body.schedule))
    .bind(&active_from)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(row) = row else { return Ok(None) };
    let texts: Vec<&str> = body.items.iter().map(|item| item.text.as_str()).collect();
    let sub_items: Vec<Json<&[SubItemNode]>> = body.items.iter().map(|item| Json(item.sub_items.as_slice())).collect();
    sqlx::query(
        "insert into checklist_template_items (user_id, template_id, text, sub_items, position, active_from)
         select $1, $2, sent.text, sent.sub_items, sent.at - 1, $5::date
         from unnest($3::text[], $4::jsonb[]) with ordinality as sent (text, sub_items, at)",
    )
    .bind(scope.user_id)
    .bind(row.id)
    .bind(texts)
    .bind(sub_items)
    .bind(&active_from)
    .execute(&mut *tx)
    .await?;
    let view = detail_of(&mut tx, scope, row).await?;
    tx.commit().await?;
    Ok(Some(view))
}

/// Starts today, so a schedule that matches today adds the template's items to today's list. The flag is false when the
/// same id was posted before with the same body.
pub async fn create_template(conn: &mut Conn, scope: Scope, body: TemplateCreate) -> Res<(TemplateDetailView, bool)> {
    if let Some(repeated) = replay_template(conn, scope, &body).await? {
        return Ok((repeated, false));
    }
    keep_today(conn, scope).await?;
    if let Some(view) = insert_template(conn, scope, &body).await? {
        keep_today(conn, scope).await?;
        return Ok((view, true));
    }
    // A twin request with the same id won the race between the check above and the insert. When the id is another
    // user's there is no twin of ours, and the conflict stands.
    let twin = replay_template(conn, scope, &body).await?.ok_or_else(id_conflict)?;
    Ok((twin, false))
}

/// Archived templates take no change but restoring. A new schedule, or a restore, moves a switched-on template's start
/// to tomorrow at the earliest so today's list is not rewritten.
pub async fn patch_template(conn: &mut Conn, scope: Scope, id: Uuid, patch: TemplatePatch) -> Res<TemplateDetailView> {
    keep_today(conn, scope).await?;
    let today = scope.today();
    let mut tx = conn.begin().await?;
    let mut row = lock_template(&mut tx, scope, id).await?;
    let restored = row.archived && patch.archived == Some(false);
    if row.archived && !restored {
        return Err(ApiError::new(409, "template_archived"));
    }
    match patch.on {
        Some(false) => row.active_from = None,
        Some(true) if row.active_from.is_none() => {
            row.active_from = Some(active_from_on_switch_on(PeriodKind::Day, &today));
        }
        _ => {}
    }
    let rescheduled = patch.schedule.as_ref().is_some_and(|schedule| *schedule != row.schedule);
    if rescheduled || restored {
        row.active_from = row.active_from.map(|from| from.max(add_days(&today, 1)));
    }
    if let Some(name) = patch.name {
        row.name = name;
    }
    if let Some(schedule) = patch.schedule {
        row.schedule = schedule;
    }
    row.archived = patch.archived.unwrap_or(row.archived);

    sqlx::query(
        "update checklist_templates set name = $3, schedule = $4, active_from = $5::date,
                archived_at = case when $6 then coalesce(archived_at, now()) end
         where user_id = $1 and id = $2",
    )
    .bind(scope.user_id)
    .bind(id)
    .bind(&row.name)
    .bind(Json(&row.schedule))
    .bind(&row.active_from)
    .bind(row.archived)
    .execute(&mut *tx)
    .await?;
    let view = detail_of(&mut tx, scope, row).await?;
    tx.commit().await?;
    Ok(view)
}

/// What a repeated item create with a known id answers: the stored item if it is in the same template with the same
/// text and sub-items, else 409 `id_conflict`. None when the body has no id or nothing is stored under it.
async fn replay_item(
    conn: &mut Conn,
    scope: Scope,
    template_id: Uuid,
    body: &TemplateItemCreate,
) -> Res<Option<TemplateItemView>> {
    #[derive(FromRow)]
    struct Stored {
        #[sqlx(flatten)]
        item: TemplateItemView,
        template_id: Uuid,
        deleted: bool,
    }
    let Some(id) = body.id else { return Ok(None) };
    let stored: Option<Stored> = sqlx::query_as(sql!(
        "select {ITEM}, template_id, deleted_at is not null as deleted
         from checklist_template_items where user_id = $1 and id = $2"
    ))
    .bind(scope.user_id)
    .bind(id)
    .fetch_optional(conn)
    .await?;
    let Some(Stored { item, template_id: stored_in, deleted }) = stored else { return Ok(None) };
    if deleted || stored_in != template_id || item.text != body.text || item.sub_items != body.sub_items {
        return Err(id_conflict());
    }
    Ok(Some(item))
}

/// Goes last and starts tomorrow. The flag is false when the same id was posted before with the same body.
pub async fn add_template_item(
    conn: &mut Conn,
    scope: Scope,
    template_id: Uuid,
    body: TemplateItemCreate,
) -> Res<(TemplateItemView, bool)> {
    if let Some(repeated) = replay_item(conn, scope, template_id, &body).await? {
        return Ok((repeated, false));
    }
    keep_today(conn, scope).await?;
    let mut tx = conn.begin().await?;
    lock_live_template(&mut tx, scope, template_id).await?;
    let item: Option<TemplateItemView> = sqlx::query_as(sql!(
        "insert into checklist_template_items (id, user_id, template_id, text, sub_items, active_from, position)
         select coalesce($1, gen_random_uuid()), $2, $3, $4, $5, $6::date, coalesce(max(position), -1) + 1
         from checklist_template_items where user_id = $2 and template_id = $3
         on conflict (id) do nothing returning {ITEM}"
    ))
    .bind(body.id)
    .bind(scope.user_id)
    .bind(template_id)
    .bind(&body.text)
    .bind(Json(&body.sub_items))
    .bind(add_days(&scope.today(), 1))
    .fetch_optional(&mut *tx)
    .await?;
    tx.commit().await?;
    if let Some(item) = item {
        return Ok((item, true));
    }
    // A twin request with the same id won the race between the check above and the insert.
    let twin = replay_item(conn, scope, template_id, &body).await?.ok_or_else(id_conflict)?;
    Ok((twin, false))
}

/// Locks the template an item is in, then reads the item: 404 when either is gone, 409 when the template is archived.
async fn lock_item(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<TemplateItemView> {
    let template_id: Option<Uuid> =
        sqlx::query_scalar("select template_id from checklist_template_items where user_id = $1 and id = $2")
            .bind(scope.user_id)
            .bind(id)
            .fetch_optional(&mut *conn)
            .await?;
    lock_live_template(conn, scope, template_id.ok_or_else(ApiError::not_found)?).await?;
    sqlx::query_as(sql!(
        "select {ITEM} from checklist_template_items where user_id = $1 and id = $2 and deleted_at is null"
    ))
    .bind(scope.user_id)
    .bind(id)
    .fetch_optional(conn)
    .await?
    .ok_or_else(ApiError::not_found)
}

/// A text or sub-item change moves nothing, and like a new item it only reaches days that are not stored yet.
pub async fn patch_template_item(
    conn: &mut Conn,
    scope: Scope,
    id: Uuid,
    patch: TemplateItemPatch,
) -> Res<TemplateItemView> {
    keep_today(conn, scope).await?;
    let mut tx = conn.begin().await?;
    let mut item = lock_item(&mut tx, scope, id).await?;
    item.text = patch.text.unwrap_or(item.text);
    item.sub_items = patch.sub_items.unwrap_or(item.sub_items);
    sqlx::query("update checklist_template_items set text = $3, sub_items = $4 where user_id = $1 and id = $2")
        .bind(scope.user_id)
        .bind(id)
        .bind(&item.text)
        .bind(Json(&item.sub_items))
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(item)
}

/// Deletes one item: it leaves the template and fills no day from now on. Today is stored first, so today's list keeps
/// it, as do the days already stored; the row stays behind `deleted_at` so those copies keep their link.
pub async fn delete_template_item(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<()> {
    keep_today(conn, scope).await?;
    let mut tx = conn.begin().await?;
    let template_id: Option<Uuid> = sqlx::query_scalar(
        "select template_id from checklist_template_items where user_id = $1 and id = $2 and deleted_at is null",
    )
    .bind(scope.user_id)
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?;
    lock_live_template(&mut tx, scope, template_id.ok_or_else(ApiError::not_found)?).await?;
    sqlx::query("update checklist_template_items set deleted_at = now() where user_id = $1 and id = $2")
        .bind(scope.user_id)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

/// Deletes a template, archived or not, and so its items; like deleting an item, stored days keep their to-dos.
pub async fn delete_template(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<()> {
    keep_today(conn, scope).await?;
    let mut tx = conn.begin().await?;
    lock_template(&mut tx, scope, id).await?;
    sqlx::query("update checklist_templates set deleted_at = now() where user_id = $1 and id = $2")
        .bind(scope.user_id)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

/// `ids` must be exactly the template's items that are not archived; an archived template takes no reorder.
pub async fn reorder_template_items(conn: &mut Conn, scope: Scope, template_id: Uuid, ids: &[Uuid]) -> Res<()> {
    keep_today(conn, scope).await?;
    let mut tx = conn.begin().await?;
    lock_live_template(&mut tx, scope, template_id).await?;
    let own: Vec<Uuid> = sqlx::query_scalar(
        "select id from checklist_template_items
         where user_id = $1 and template_id = $2 and archived_at is null and deleted_at is null",
    )
    .bind(scope.user_id)
    .bind(template_id)
    .fetch_all(&mut *tx)
    .await?;
    check_order(ids, own)?;
    sqlx::query(
        "update checklist_template_items i set position = sent.at - 1
         from unnest($2::uuid[]) with ordinality as sent (id, at) where i.user_id = $1 and i.id = sent.id",
    )
    .bind(scope.user_id)
    .bind(ids)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}
