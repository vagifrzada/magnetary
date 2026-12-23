use axum::extract::{Request, State};
use axum::http::HeaderMap;
use axum::middleware::Next;
use axum::response::Response;
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use chrono::{DateTime, Duration, Utc};
use serde_json::Value;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::shared::settings::read_settings;
use crate::shared::text::js_prefix;
use crate::web::{Auth, header_text};

pub const SESSION_COOKIE: &str = "magnetary_session";
pub const SESSION_TTL: Duration = Duration::days(90);
const LAST_USED_REFRESH: Duration = Duration::hours(1);
const USER_AGENT_MAX: usize = 300;

/// The database keeps only the sha256 hex of a token (session cookies and one-time links).
pub fn hash_token(token: &str) -> String {
    Sha256::digest(token).iter().map(|byte| format!("{byte:02x}")).collect()
}

/// 32 random bytes in base64url.
pub fn new_token() -> String {
    URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>())
}

/// Starts a session for the user and returns its token. Expired sessions are swept on the way. The browser's user agent
/// (cut to 300 characters) names the device in the signed-in list.
pub async fn create_session(
    conn: &mut Conn,
    user_id: Uuid,
    now: DateTime<Utc>,
    user_agent: Option<&str>,
) -> Res<String> {
    let token = new_token();
    sqlx::query("delete from sessions where expires_at <= $1").bind(now).execute(&mut *conn).await?;
    sqlx::query(
        "insert into sessions (token_hash, user_id, expires_at, last_used_at, user_agent) values ($1, $2, $3, $4, $5)",
    )
    .bind(hash_token(&token))
    .bind(user_id)
    .bind(now + SESSION_TTL)
    .bind(now)
    .bind(user_agent.map(|agent| js_prefix(agent, USER_AGENT_MAX)).filter(|agent| !agent.is_empty()))
    .execute(conn)
    .await?;
    Ok(token)
}

pub async fn delete_session(conn: &mut Conn, token: &str) -> Res<()> {
    sqlx::query("delete from sessions where token_hash = $1").bind(hash_token(token)).execute(conn).await?;
    Ok(())
}

/// Ends every session of one user, except `keep` when given.
pub async fn delete_user_sessions(conn: &mut Conn, user_id: Uuid, keep: Option<Uuid>) -> Res<()> {
    sqlx::query("delete from sessions where user_id = $1 and ($2::uuid is null or id <> $2)")
        .bind(user_id)
        .bind(keep)
        .execute(conn)
        .await?;
    Ok(())
}

/// Ends every session (or every session of one user), so they have to log in again. Returns how many there were.
pub async fn revoke_sessions(conn: &mut Conn, user_id: Option<Uuid>) -> Res<u64> {
    let ended = sqlx::query("delete from sessions where $1::uuid is null or user_id = $1").bind(user_id);
    Ok(ended.execute(conn).await?.rows_affected())
}

pub struct SessionToken {
    pub token: String,
    /// From the `Authorization` header (the desktop app), not the cookie.
    pub bearer: bool,
}

/// The session token a request carries: an `Authorization: Bearer` header first, else the session cookie.
pub fn session_token(headers: &HeaderMap) -> Option<SessionToken> {
    let bearer = header_text(headers, "authorization").and_then(|value| {
        let token = value.strip_prefix("Bearer ")?.to_string();
        let shaped = !token.is_empty() && token.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
        shaped.then_some(token)
    });
    if let Some(token) = bearer {
        return Some(SessionToken { token, bearer: true });
    }
    headers
        .get_all("cookie")
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|list| list.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .find(|(name, _)| *name == SESSION_COOKIE)
        .map(|(_, value)| value.trim_matches('"').to_string())
        .filter(|token| !token.is_empty())
        .map(|token| SessionToken { token, bearer: false })
}

#[derive(sqlx::FromRow)]
struct Found {
    session_id: Uuid,
    user_id: Uuid,
    role: String,
    last_used_at: DateTime<Utc>,
    user_agent: Option<String>,
    settings: Option<Value>,
}

/// Who a request is from: 401 `unauthorized` unless it carries a live session token (bearer or cookie) of a user who is
/// not turned off. Notes the session as used when that was over an hour ago, and keeps the browser's user agent of one
/// that has none. A bearer session's expiry moves to 90 days from that use, so the app keeps its login while it is
/// used; a cookie session keeps 90 days from login.
pub async fn authenticate(deps: &Deps, headers: &HeaderMap) -> Res<Auth> {
    let unauthorized = || ApiError::new(401, "unauthorized");
    let SessionToken { token, bearer } = session_token(headers).ok_or_else(unauthorized)?;
    let now = deps.clock.now();
    let mut conn = deps.db.acquire().await?;
    let found: Option<Found> = sqlx::query_as(
        "select s.id as session_id, u.id as user_id, u.role, s.last_used_at, s.user_agent, st.data as settings
         from sessions s join users u on u.id = s.user_id left join user_settings st on st.user_id = u.id
         where s.token_hash = $1 and s.expires_at > $2 and u.disabled_at is null",
    )
    .bind(hash_token(&token))
    .bind(now)
    .fetch_optional(&mut *conn)
    .await?;
    let found = found.ok_or_else(unauthorized)?;

    // Sessions made before the user agent was stored name their device on their next request.
    let user_agent = match found.user_agent {
        None => header_text(headers, "user-agent").filter(|agent| !agent.is_empty()),
        Some(_) => None,
    };
    let stale = now - found.last_used_at > LAST_USED_REFRESH;
    if stale || user_agent.is_some() {
        sqlx::query(
            "update sessions set
               last_used_at = case when $2 then $3 else last_used_at end,
               expires_at = case when $2 and $4 then $5 else expires_at end,
               user_agent = coalesce($6, user_agent)
             where id = $1",
        )
        .bind(found.session_id)
        .bind(stale)
        .bind(now)
        .bind(bearer)
        .bind(now + SESSION_TTL)
        .bind(user_agent.as_deref().map(|agent| js_prefix(agent, USER_AGENT_MAX)))
        .execute(&mut *conn)
        .await?;
    }
    Ok(Auth {
        user_id: found.user_id,
        session_id: found.session_id,
        role: found.role,
        time_zone: read_settings(found.settings.as_ref()).time_zone,
    })
}

/// Lets only logged-in requests through, with their `Auth` for the handlers.
pub async fn require_auth(State(deps): State<Deps>, mut request: Request, next: Next) -> Result<Response, ApiError> {
    let auth = authenticate(&deps, request.headers()).await?;
    request.extensions_mut().insert(auth);
    Ok(next.run(request).await)
}
