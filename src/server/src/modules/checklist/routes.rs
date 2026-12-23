//! /api/checklist: the days, their to-dos and notes, the templates and the stats.

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::{delete, get, patch, post, put};
use serde_json::json;

use super::schemas::*;
use super::stats::checklist_stats;
use super::stats_input::load_stats_input;
use super::{days, fill, templates};
use crate::deps::Deps;
use crate::errors::Res;
use crate::scope::Scope;
use crate::shared::notes::{NOTE_BODY, NoteBody};
use crate::shared::periods::period_key;
use crate::web::{Body, Query, created, id_param, no_content, ok};

pub fn router() -> Router<Deps> {
    Router::new()
        .route("/stats", get(stats))
        .route("/days/{date}", get(day))
        .route("/days/{date}/items", post(add_item))
        .route("/days/{date}/fill", post(fill_day))
        .route("/days/{date}/reorder", post(reorder_day))
        .route("/days/{date}/note", put(save_note))
        .route("/days/{date}/archive", post(archive_day))
        .route("/days/{date}/restore", post(restore_day))
        .route("/days/{date}/archived", delete(delete_archived))
        .route("/days/{date}/template-items/{id}", patch(patch_planned).delete(remove_planned))
        .route("/day-items/{id}", patch(patch_item).delete(remove_item))
        .route("/templates", get(list_templates).post(create_template))
        .route("/templates/{id}", get(get_template).patch(patch_template).delete(delete_template))
        .route("/templates/{id}/items", post(add_template_item))
        .route("/templates/{id}/reorder", post(reorder_template))
        .route("/template-items/{id}", patch(patch_template_item).delete(delete_template_item))
}

/// A date from the path; 400 `validation` when it is not one.
fn date_param(text: &str) -> Res<String> {
    ISO_DATE.parse(Some(&json!(text)))
}

/// Habits, day scores and tick times of one week, month or year (`?kind=week|month|year&period=<key>`).
async fn stats(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    let StatsQuery { kind, period } = query.parse(&STATS_QUERY)?;
    let input = load_stats_input(&mut *deps.db.acquire().await?, scope).await?;
    ok(checklist_stats(&input, kind, &period.unwrap_or_else(|| period_key(kind, &input.today))))
}

async fn day(State(deps): State<Deps>, scope: Scope, Path(date): Path<String>) -> Res<Response> {
    let date = date_param(&date)?;
    ok(days::day_for(&mut *deps.db.acquire().await?, scope, &date, &scope.today()).await?)
}

async fn add_item(State(deps): State<Deps>, scope: Scope, Path(date): Path<String>, body: Body) -> Res<Response> {
    let date = date_param(&date)?;
    let DayItemCreate { id, text } = body.parse(&DAY_ITEM_CREATE)?;
    let (view, new) = days::add_one_off(&mut *deps.db.acquire().await?, scope, &date, &text, id).await?;
    created(view, new)
}

async fn fill_day(State(deps): State<Deps>, scope: Scope, Path(date): Path<String>, body: Body) -> Res<Response> {
    let date = date_param(&date)?;
    let FillBody { template_id } = body.parse(&FILL_BODY)?;
    let today = scope.today();
    let mut conn = deps.db.acquire().await?;
    let added = fill::fill_from_template(&mut conn, scope, &date, &today, template_id).await?;
    ok(json!({ "added": added, "day": days::day_for(&mut conn, scope, &date, &today).await? }))
}

async fn reorder_day(State(deps): State<Deps>, scope: Scope, Path(date): Path<String>, body: Body) -> Res<Response> {
    let date = date_param(&date)?;
    let ReorderBody { ids } = body.parse(&REORDER_BODY)?;
    days::reorder_day(&mut *deps.db.acquire().await?, scope, &date, &ids).await?;
    no_content()
}

async fn save_note(State(deps): State<Deps>, scope: Scope, Path(date): Path<String>, body: Body) -> Res<Response> {
    let date = date_param(&date)?;
    let note: NoteBody = body.parse(&NOTE_BODY)?;
    let updated_at = days::save_note(&mut *deps.db.acquire().await?, scope, &date, note).await?;
    ok(json!({ "updatedAt": updated_at }))
}

async fn patch_item(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, body: Body) -> Res<Response> {
    let id = id_param(&id)?;
    let patch = body.parse(&DAY_ITEM_PATCH)?;
    ok(days::patch_day_item(&mut *deps.db.acquire().await?, scope, id, patch).await?)
}

async fn remove_item(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    let id = id_param(&id)?;
    days::remove_day_item(&mut *deps.db.acquire().await?, scope, id).await?;
    no_content()
}

/// How the web ticks or removes a preview: the day's row is stored first, then acted on like any other.
async fn patch_planned(
    State(deps): State<Deps>,
    scope: Scope,
    Path((date, id)): Path<(String, String)>,
    body: Body,
) -> Res<Response> {
    let date = date_param(&date)?;
    let template_item_id = id_param(&id)?;
    let mut patch: DayItemPatch = body.parse(&DAY_ITEM_PATCH)?;
    let mut conn = deps.db.acquire().await?;
    let id = days::stored_template_row(&mut conn, scope, &date, template_item_id).await?;
    patch.on.get_or_insert(date);
    ok(days::patch_day_item(&mut conn, scope, id, patch).await?)
}

async fn remove_planned(
    State(deps): State<Deps>,
    scope: Scope,
    Path((date, id)): Path<(String, String)>,
) -> Res<Response> {
    let date = date_param(&date)?;
    let template_item_id = id_param(&id)?;
    let mut conn = deps.db.acquire().await?;
    let id = days::stored_template_row(&mut conn, scope, &date, template_item_id).await?;
    days::remove_day_item(&mut conn, scope, id).await?;
    no_content()
}

/// Archive checklist: the day's to-dos go into its Archived fold. Answers the day.
async fn archive_day(State(deps): State<Deps>, scope: Scope, Path(date): Path<String>) -> Res<Response> {
    let date = date_param(&date)?;
    let today = scope.today();
    let mut conn = deps.db.acquire().await?;
    days::archive_day(&mut conn, scope, &date, &today).await?;
    ok(days::day_for(&mut conn, scope, &date, &today).await?)
}

/// Brings the day's archived to-dos back. Answers the day.
async fn restore_day(State(deps): State<Deps>, scope: Scope, Path(date): Path<String>) -> Res<Response> {
    let date = date_param(&date)?;
    let mut conn = deps.db.acquire().await?;
    days::restore_day(&mut conn, scope, &date).await?;
    ok(days::day_for(&mut conn, scope, &date, &scope.today()).await?)
}

/// Deletes the day's archived to-dos for good.
async fn delete_archived(State(deps): State<Deps>, scope: Scope, Path(date): Path<String>) -> Res<Response> {
    let date = date_param(&date)?;
    days::delete_archived(&mut *deps.db.acquire().await?, scope, &date).await?;
    no_content()
}

async fn list_templates(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    let TemplatesQuery { all } = query.parse(&TEMPLATES_QUERY)?;
    ok(templates::list_templates(&mut *deps.db.acquire().await?, scope, all.is_some()).await?)
}

async fn create_template(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let body = body.parse(&TEMPLATE_CREATE)?;
    let (view, new) = templates::create_template(&mut *deps.db.acquire().await?, scope, body).await?;
    created(view, new)
}

async fn get_template(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    let id = id_param(&id)?;
    ok(templates::get_template(&mut *deps.db.acquire().await?, scope, id).await?)
}

async fn patch_template(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, body: Body) -> Res<Response> {
    let id = id_param(&id)?;
    let patch = body.parse(&TEMPLATE_PATCH)?;
    ok(templates::patch_template(&mut *deps.db.acquire().await?, scope, id, patch).await?)
}

async fn delete_template(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    let id = id_param(&id)?;
    templates::delete_template(&mut *deps.db.acquire().await?, scope, id).await?;
    no_content()
}

async fn add_template_item(
    State(deps): State<Deps>,
    scope: Scope,
    Path(id): Path<String>,
    body: Body,
) -> Res<Response> {
    let id = id_param(&id)?;
    let body = body.parse(&TEMPLATE_ITEM_CREATE)?;
    let (view, new) = templates::add_template_item(&mut *deps.db.acquire().await?, scope, id, body).await?;
    created(view, new)
}

async fn reorder_template(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, body: Body) -> Res<Response> {
    let id = id_param(&id)?;
    let ReorderBody { ids } = body.parse(&REORDER_BODY)?;
    templates::reorder_template_items(&mut *deps.db.acquire().await?, scope, id, &ids).await?;
    no_content()
}

async fn patch_template_item(
    State(deps): State<Deps>,
    scope: Scope,
    Path(id): Path<String>,
    body: Body,
) -> Res<Response> {
    let id = id_param(&id)?;
    let patch = body.parse(&TEMPLATE_ITEM_PATCH)?;
    ok(templates::patch_template_item(&mut *deps.db.acquire().await?, scope, id, patch).await?)
}

async fn delete_template_item(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    let id = id_param(&id)?;
    templates::delete_template_item(&mut *deps.db.acquire().await?, scope, id).await?;
    no_content()
}
