//! /api/goals.

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::{get, patch, post};

use super::schemas::*;
use super::service;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::scope::Scope;
use crate::web::{Body, Query, created, id_param, no_content, ok};

pub fn router() -> Router<Deps> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/reorder", post(reorder))
        .route("/{id}", patch(edit))
        .route("/{id}/move", post(move_on))
}

async fn list(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    let GoalsQuery { kind, period, all } = query.parse(&GOALS_QUERY)?;
    ok(service::list_goals(&mut *deps.db.acquire().await?, scope, kind, &period, all.is_some()).await?)
}

async fn create(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let goal = body.parse(&GOAL_CREATE)?;
    let (view, new) = service::create_goal(&mut *deps.db.acquire().await?, scope, goal).await?;
    created(view, new)
}

async fn reorder(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let order = body.parse(&GOAL_REORDER)?;
    service::reorder_goals(&mut *deps.db.acquire().await?, scope, order).await?;
    no_content()
}

async fn edit(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, body: Body) -> Res<Response> {
    let id = id_param(&id)?;
    let patch: GoalPatch = body.parse(&GOAL_PATCH)?;
    if patch == GoalPatch::default() {
        return Err(ApiError::with(400, "validation", "Send at least one field."));
    }
    ok(service::patch_goal(&mut *deps.db.acquire().await?, scope, id, patch).await?)
}

async fn move_on(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    let id = id_param(&id)?;
    let (view, new) = service::move_goal(&mut *deps.db.acquire().await?, scope, id).await?;
    created(view, new)
}
