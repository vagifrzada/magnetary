//! /api/auth: login, logout, the current user, and the one-time invite and reset links.

use std::sync::LazyLock;

use axum::Router;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use serde::Deserialize;
use serde_json::json;
use sqlx::Connection;

use super::links::{LinkKind, consume_link, peek_link};
use super::me::load_me;
use super::password::{hash_password, verify_password};
use super::sessions::{SESSION_COOKIE, SESSION_TTL, authenticate, create_session, delete_session, session_token};
use super::users::{create_user, set_password, user_by_email};
use crate::clock::iso;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::modules::seed_new_user;
use crate::schema::{Schema, email, object, string};
use crate::scope::Scope;
use crate::web::{Body, ClientIp, header_text, no_content, ok};

/// A login name: trimmed and lowercased, so ` Owner@X.com ` and `owner@x.com` are the same account.
pub fn email_name() -> Schema {
    const MESSAGE: &str = "Enter a valid email.";
    email(MESSAGE).max_msg(254, MESSAGE).cleaned(|text| crate::shared::text::js_trim(text).to_lowercase())
}

/// bcrypt reads at most 72 bytes, so a longer password would be cut silently.
pub fn new_password() -> Schema {
    string()
        .min_msg(8, "Use at least 8 characters.")
        .refine(|value| value.as_str().is_some_and(|text| text.len() <= 72), "Use at most 72 bytes.")
}

pub fn user_name() -> Schema {
    string().trim().min_msg(1, "Enter a name.").max(60)
}

static LOGIN_BODY: LazyLock<Schema> =
    LazyLock::new(|| object([("email", email_name()), ("password", string().min(1).max(200))]));

static JOIN_BODY: LazyLock<Schema> = LazyLock::new(|| {
    object([("token", string().min(1)), ("name", user_name()), ("email", email_name()), ("password", new_password())])
});

static RESET_BODY: LazyLock<Schema> =
    LazyLock::new(|| object([("token", string().min(1)), ("password", new_password())]));

#[derive(Deserialize)]
struct LoginBody {
    email: String,
    password: String,
}

#[derive(Deserialize)]
struct JoinBody {
    token: String,
    name: String,
    email: String,
    password: String,
}

#[derive(Deserialize)]
struct ResetBody {
    token: String,
    password: String,
}

/// Compared against when the email has no user, so the response time doesn't tell which emails exist.
const DUMMY_HASH: &str = "$2b$12$E1HHDMprgCAdtR1xM5kdHes7zOn/E5KbBfO.Z/AzDYP3LWyJrb1GO";

pub fn router() -> Router<Deps> {
    Router::new()
        .route("/login", post(login))
        .route("/logout", post(logout))
        .route("/me", get(me))
        .route("/links/{token}", get(link))
        .route("/join", post(join))
        .route("/reset", post(reset))
}

fn cookie(deps: &Deps, value: &str, attributes: &str) -> Res<HeaderValue> {
    let secure = deps.secure_cookies;
    #[cfg(feature = "test-hooks")]
    let secure = secure || crate::test_hooks::secure();
    let secure = if secure { "; Secure" } else { "" };
    let text = format!("{SESSION_COOKIE}={value}{attributes}; Path=/; HttpOnly{secure}; SameSite=Lax");
    HeaderValue::from_str(&text).map_err(ApiError::other)
}

/// An empty answer that starts the browser's session.
fn with_session(deps: &Deps, status: StatusCode, token: &str) -> Res<Response> {
    let expires = (deps.clock.now() + SESSION_TTL).format("%a, %d %b %Y %H:%M:%S GMT");
    let attributes = format!("; Max-Age={}; Expires={expires}", SESSION_TTL.num_seconds());
    Ok((status, [(header::SET_COOKIE, cookie(deps, token, &attributes)?)]).into_response())
}

async fn login(State(deps): State<Deps>, ClientIp(ip): ClientIp, headers: HeaderMap, body: Body) -> Res<Response> {
    let (by_ip, by_email, now) = (&deps.auth.logins_by_ip, &deps.auth.logins_by_email, deps.clock.now());
    let too_many = || ApiError::new(429, "too_many_attempts");
    if by_ip.is_blocked(&ip, now) {
        return Err(too_many());
    }
    let LoginBody { email, password } = body.parse(&LOGIN_BODY)?;
    if by_email.is_blocked(&email, now) {
        return Err(too_many());
    }
    let user =
        user_by_email(&mut *deps.db.acquire().await?, &email).await?.filter(|user| !user.password_hash.is_empty());
    let hash = user.as_ref().map_or(DUMMY_HASH, |user| &user.password_hash);
    let matches = verify_password(&password, hash).await?;
    let Some(user) = user.filter(|user| matches && user.disabled_at.is_none()) else {
        by_ip.record_failure(&ip, now);
        by_email.record_failure(&email, now);
        return Err(ApiError::new(401, "invalid_credentials"));
    };
    by_ip.reset(&ip, now);
    by_email.reset(&email, now);
    let agent = header_text(&headers, "user-agent");
    let token = create_session(&mut *deps.db.acquire().await?, user.id, now, agent.as_deref()).await?;
    // The desktop app keeps the token itself and sends it as a bearer header; a browser gets the cookie.
    if header_text(&headers, "x-magnetary-client").as_deref() == Some("desktop") {
        return ok(json!({ "token": token }));
    }
    with_session(&deps, StatusCode::NO_CONTENT, &token)
}

async fn logout(State(deps): State<Deps>, headers: HeaderMap) -> Res<Response> {
    authenticate(&deps, &headers).await?;
    let carried = session_token(&headers);
    if let Some(carried) = &carried {
        delete_session(&mut *deps.db.acquire().await?, &carried.token).await?;
    }
    if carried.is_some_and(|carried| carried.bearer) {
        return no_content();
    }
    let clear = cookie(&deps, "", "; Expires=Thu, 01 Jan 1970 00:00:00 GMT")?;
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, clear)]).into_response())
}

async fn me(State(deps): State<Deps>, headers: HeaderMap) -> Res<Response> {
    let auth = authenticate(&deps, &headers).await?;
    ok(load_me(&mut *deps.db.acquire().await?, &deps, auth.user_id).await?)
}

async fn link(State(deps): State<Deps>, Path(token): Path<String>) -> Res<Response> {
    let mut conn = deps.db.acquire().await?;
    let found = peek_link(&mut conn, &token, deps.clock.now()).await?;
    let (kind, user_id) = found.ok_or_else(|| ApiError::new(410, "link_expired"))?;
    let email: Option<String> =
        sqlx::query_scalar("select email from users where id = $1").bind(user_id).fetch_optional(&mut *conn).await?;
    ok(json!({ "kind": kind, "email": email }))
}

async fn join(State(deps): State<Deps>, headers: HeaderMap, body: Body) -> Res<Response> {
    let JoinBody { token, name, email, password } = body.parse(&JOIN_BODY)?;
    let password_hash = hash_password(&password, 12).await?;
    let now = deps.clock.now();
    let mut conn = deps.db.acquire().await?;
    let mut tx = conn.begin().await?;
    let (link_id, _) = consume_link(&mut tx, &token, LinkKind::Invite, now).await?;
    let user = create_user(&mut tx, &email, &name, &password_hash, "member").await?;
    sqlx::query("update auth_links set user_id = $2 where id = $1")
        .bind(link_id)
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    seed_new_user(&mut tx, Scope::new(deps.clock, user.id, None)).await?;
    let agent = header_text(&headers, "user-agent");
    let session = create_session(&mut tx, user.id, now, agent.as_deref()).await?;
    tx.commit().await?;
    with_session(&deps, StatusCode::CREATED, &session)
}

async fn reset(State(deps): State<Deps>, headers: HeaderMap, body: Body) -> Res<Response> {
    let ResetBody { token, password } = body.parse(&RESET_BODY)?;
    let password_hash = hash_password(&password, 12).await?;
    let now = deps.clock.now();
    let mut conn = deps.db.acquire().await?;
    let mut tx = conn.begin().await?;
    let (_, user_id) = consume_link(&mut tx, &token, LinkKind::Reset, now).await?;
    let user_id = user_id.ok_or_else(|| ApiError::new(410, "link_expired"))?;
    set_password(&mut tx, user_id, &password_hash).await?;
    let agent = header_text(&headers, "user-agent");
    let session = create_session(&mut tx, user_id, now, agent.as_deref()).await?;
    tx.commit().await?;
    with_session(&deps, StatusCode::NO_CONTENT, &session)
}

/// Used by the session list and the family page.
pub(super) fn moment(at: chrono::DateTime<chrono::Utc>) -> String {
    iso(at)
}
