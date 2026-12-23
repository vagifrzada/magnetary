//! /api/admin: the family list, invite and reset links, and turning people off. Never anyone's own data. Every handler
//! takes `Admin`, which answers 403 `forbidden` to a member.

use std::sync::LazyLock;

use axum::Router;
use axum::extract::{FromRequestParts, Path, State};
use axum::http::request::Parts;
use axum::response::Response;
use axum::routing::{get, patch, post};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::Connection;
use uuid::Uuid;

use super::links::{LinkKind, create_link};
use super::routes::moment;
use super::sessions::delete_user_sessions;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::schema::{Schema, boolean, object};
use crate::web::{Auth, Body, answer, id_param, no_content, ok};

/// The logged-in user, who is the admin.
struct Admin(Auth);

impl<S: Send + Sync> FromRequestParts<S> for Admin {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, state: &S) -> Res<Admin> {
        let auth = Auth::from_request_parts(parts, state).await?;
        if auth.role == "admin" { Ok(Admin(auth)) } else { Err(ApiError::new(403, "forbidden")) }
    }
}

static FAMILY_PATCH: LazyLock<Schema> = LazyLock::new(|| object([("disabled", boolean())]));

#[derive(Deserialize)]
struct FamilyPatch {
    disabled: bool,
}

pub fn router() -> Router<Deps> {
    Router::new()
        .route("/users", get(list_users))
        .route("/invites", post(invite))
        .route("/users/{id}/reset-link", post(reset_link))
        .route("/users/{id}", patch(patch_user))
}

#[derive(sqlx::FromRow)]
struct Member {
    id: Uuid,
    email: String,
    name: String,
    role: String,
    disabled: bool,
    created_at: DateTime<Utc>,
    last_seen_at: Option<DateTime<Utc>>,
}

async fn list_users(State(deps): State<Deps>, _admin: Admin) -> Res<Response> {
    let rows: Vec<Member> = sqlx::query_as(
        "select u.id, u.email, u.name, u.role, u.disabled_at is not null as disabled, u.created_at,
                max(s.created_at) as last_seen_at
         from users u left join sessions s on s.user_id = u.id group by u.id order by u.created_at",
    )
    .fetch_all(&deps.db)
    .await?;
    let members: Vec<Value> = rows
        .into_iter()
        .map(|row| {
            json!({
                "id": row.id, "email": row.email, "name": row.name, "role": row.role, "disabled": row.disabled,
                "createdAt": moment(row.created_at), "lastSeenAt": row.last_seen_at.map(moment),
            })
        })
        .collect();
    ok(members)
}

async fn invite(State(deps): State<Deps>, Admin(auth): Admin) -> Res<Response> {
    let mut conn = deps.db.acquire().await?;
    let token = create_link(&mut conn, LinkKind::Invite, None, auth.user_id, deps.clock.now()).await?;
    answer(201, json!({ "path": format!("/join/{token}") }))
}

async fn reset_link(State(deps): State<Deps>, Admin(auth): Admin, Path(id): Path<String>) -> Res<Response> {
    let user_id = id_param(&id)?;
    let now = deps.clock.now();
    let mut conn = deps.db.acquire().await?;
    let mut tx = conn.begin().await?;
    let user: Option<Uuid> =
        sqlx::query_scalar("select id from users where id = $1").bind(user_id).fetch_optional(&mut *tx).await?;
    if user.is_none() {
        return Err(ApiError::not_found());
    }
    // Only the newest reset link of a user works.
    sqlx::query("update auth_links set used_at = $2 where user_id = $1 and kind = 'reset' and used_at is null")
        .bind(user_id)
        .bind(now)
        .execute(&mut *tx)
        .await?;
    let token = create_link(&mut tx, LinkKind::Reset, Some(user_id), auth.user_id, now).await?;
    tx.commit().await?;
    answer(201, json!({ "path": format!("/reset/{token}") }))
}

async fn patch_user(State(deps): State<Deps>, Admin(auth): Admin, Path(id): Path<String>, body: Body) -> Res<Response> {
    let user_id = id_param(&id)?;
    let FamilyPatch { disabled } = body.parse(&FAMILY_PATCH)?;
    if user_id == auth.user_id {
        return Err(ApiError::new(409, "cannot_disable_self"));
    }
    let mut conn = deps.db.acquire().await?;
    let mut tx = conn.begin().await?;
    let changed = sqlx::query("update users set disabled_at = $2 where id = $1")
        .bind(user_id)
        .bind(disabled.then(|| deps.clock.now()))
        .execute(&mut *tx)
        .await?;
    if changed.rows_affected() == 0 {
        return Err(ApiError::not_found());
    }
    if disabled {
        delete_user_sessions(&mut tx, user_id, None).await?;
    }
    tx.commit().await?;
    no_content()
}
