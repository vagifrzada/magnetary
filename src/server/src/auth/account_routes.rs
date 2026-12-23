//! /api/account: the logged-in user's own profile, password, signed-in devices and settings.

use std::sync::LazyLock;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::{delete, get, patch, post};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use sqlx::Connection;
use uuid::Uuid;

use super::device::{device_label, device_parts};
use super::locate::locate as locate_ip;
use super::me::load_me;
use super::password::{hash_password, verify_password};
use super::routes::{email_name, moment, new_password, user_name};
use super::sessions::delete_user_sessions;
use super::settings::{load_settings, save_settings, settings_view};
use super::users::email_taken;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::schema::{Schema, object, string};
use crate::shared::settings::{LOCATE_BODY, SETTINGS_PATCH, WeatherPlace};
use crate::web::{Auth, Body, ClientIp, id_param, no_content, ok};

static PROFILE_PATCH: LazyLock<Schema> = LazyLock::new(|| {
    object([("name", user_name().optional()), ("email", email_name().optional())])
        .strict()
        .refine(|patch| patch.as_object().is_some_and(|patch| !patch.is_empty()), "Nothing to change.")
});

static PASSWORD_CHANGE: LazyLock<Schema> =
    LazyLock::new(|| object([("current", string().min(1).max(200)), ("next", new_password())]).strict());

#[derive(Deserialize)]
struct ProfilePatch {
    name: Option<String>,
    email: Option<String>,
}

#[derive(Deserialize)]
struct PasswordChange {
    current: String,
    next: String,
}

pub fn router() -> Router<Deps> {
    Router::new()
        .route("/profile", patch(patch_profile))
        .route("/password", post(change_password))
        .route("/sessions", get(list_sessions).delete(end_other_sessions))
        .route("/sessions/{id}", delete(end_session))
        .route("/settings", get(read_settings).patch(patch_settings))
        .route("/locate", post(locate))
}

async fn patch_profile(State(deps): State<Deps>, auth: Auth, body: Body) -> Res<Response> {
    let ProfilePatch { name, email } = body.parse(&PROFILE_PATCH)?;
    let mut conn = deps.db.acquire().await?;
    sqlx::query("update users set name = coalesce($2, name), email = coalesce($3, email) where id = $1")
        .bind(auth.user_id)
        .bind(name)
        .bind(email)
        .execute(&mut *conn)
        .await
        .map_err(email_taken)?;
    ok(load_me(&mut conn, &deps, auth.user_id).await?)
}

/// 400, never 401, for a wrong password: the web app sends every 401 to the login page.
async fn change_password(State(deps): State<Deps>, auth: Auth, body: Body) -> Res<Response> {
    let (wrong, key, now) = (&deps.auth.wrong_passwords, auth.user_id.to_string(), deps.clock.now());
    if wrong.is_blocked(&key, now) {
        return Err(ApiError::new(429, "too_many_attempts"));
    }
    let PasswordChange { current, next } = body.parse(&PASSWORD_CHANGE)?;
    let stored: String = sqlx::query_scalar("select password_hash from users where id = $1")
        .bind(auth.user_id)
        .fetch_one(&deps.db)
        .await?;
    if !verify_password(&current, &stored).await? {
        wrong.record_failure(&key, now);
        return Err(ApiError::new(400, "wrong_password"));
    }
    wrong.reset(&key, now);
    let password_hash = hash_password(&next, 12).await?;
    let mut conn = deps.db.acquire().await?;
    let mut tx = conn.begin().await?;
    sqlx::query("update users set password_hash = $2 where id = $1")
        .bind(auth.user_id)
        .bind(password_hash)
        .execute(&mut *tx)
        .await?;
    delete_user_sessions(&mut tx, auth.user_id, Some(auth.session_id)).await?;
    tx.commit().await?;
    no_content()
}

async fn list_sessions(State(deps): State<Deps>, auth: Auth) -> Res<Response> {
    let rows: Vec<(Uuid, Option<String>, DateTime<Utc>, DateTime<Utc>)> = sqlx::query_as(
        "select id, user_agent, created_at, last_used_at from sessions where user_id = $1 order by created_at desc",
    )
    .bind(auth.user_id)
    .fetch_all(&deps.db)
    .await?;
    let sessions: Vec<Value> = rows
        .into_iter()
        .map(|(id, agent, created_at, last_used_at)| {
            let (browser, system) = device_parts(agent.as_deref());
            json!({
                "id": id, "device": device_label(agent.as_deref()), "browser": browser, "system": system,
                "createdAt": moment(created_at), "lastUsedAt": moment(last_used_at), "current": id == auth.session_id,
            })
        })
        .collect();
    ok(json!({ "sessions": sessions }))
}

async fn end_session(State(deps): State<Deps>, auth: Auth, Path(id): Path<String>) -> Res<Response> {
    let id = id_param(&id).map_err(|_| ApiError::not_found())?;
    if id == auth.session_id {
        return Err(ApiError::new(409, "current_session"));
    }
    let ended = sqlx::query("delete from sessions where id = $1 and user_id = $2")
        .bind(id)
        .bind(auth.user_id)
        .execute(&deps.db)
        .await?;
    if ended.rows_affected() == 0 { Err(ApiError::not_found()) } else { no_content() }
}

async fn end_other_sessions(State(deps): State<Deps>, auth: Auth) -> Res<Response> {
    delete_user_sessions(&mut *deps.db.acquire().await?, auth.user_id, Some(auth.session_id)).await?;
    no_content()
}

async fn read_settings(State(deps): State<Deps>, auth: Auth) -> Res<Response> {
    ok(settings_view(load_settings(&mut *deps.db.acquire().await?, auth.user_id).await?, &deps.env))
}

async fn patch_settings(State(deps): State<Deps>, auth: Auth, body: Body) -> Res<Response> {
    let patch: Value = body.parse(&SETTINGS_PATCH)?;
    ok(settings_view(save_settings(&mut *deps.db.acquire().await?, auth.user_id, &patch).await?, &deps.env))
}

/// The web app calls this on every load: the device's zone, and the place of its IP while the weather is automatic.
async fn locate(State(deps): State<Deps>, auth: Auth, ClientIp(ip): ClientIp, body: Body) -> Res<Response> {
    let LocateBody { time_zone } = body.parse(&LOCATE_BODY)?;
    let mut settings = load_settings(&mut *deps.db.acquire().await?, auth.user_id).await?;
    let mut patch = Map::new();
    if settings.time_zone.as_ref() != Some(&time_zone) {
        patch.insert("timeZone".into(), json!(time_zone));
    }
    if settings.weather_auto
        && let Some(place) = locate_ip(&deps, &ip).await
        && !settings.weather.as_ref().is_some_and(|known| same_place(&place, known))
    {
        patch.insert("weather".into(), json!(place));
    }
    if !patch.is_empty() {
        settings = save_settings(&mut *deps.db.acquire().await?, auth.user_id, &Value::Object(patch)).await?;
    }
    ok(settings_view(settings, &deps.env))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocateBody {
    time_zone: String,
}

fn same_place(a: &WeatherPlace, b: &WeatherPlace) -> bool {
    let near = |a: f64, b: f64| (a * 100.0 + 0.5).floor() == (b * 100.0 + 0.5).floor();
    a.name == b.name && a.time_zone == b.time_zone && near(a.latitude, b.latitude) && near(a.longitude, b.longitude)
}
