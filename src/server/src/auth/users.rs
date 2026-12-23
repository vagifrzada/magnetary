use chrono::{DateTime, Utc};
use sqlx::FromRow;
use uuid::Uuid;

use crate::db::Conn;
use crate::errors::{ApiError, Res, is_unique_violation};
use crate::shared::text::js_trim;

#[derive(Clone, Debug, FromRow)]
pub struct UserRow {
    pub id: Uuid,
    pub email: String,
    pub name: String,
    pub password_hash: String,
    pub role: String,
    pub disabled_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

const COLUMNS: &str = "id, email, name, password_hash, role, disabled_at, created_at";

fn stored_email(email: &str) -> String {
    js_trim(email).to_lowercase()
}

/// Emails are stored lowercased; the lookup is case-blind anyway.
pub async fn user_by_email(conn: &mut Conn, email: &str) -> Res<Option<UserRow>> {
    let query = sqlx::query_as(crate::sql!("select {COLUMNS} from users where lower(email) = $1"));
    Ok(query.bind(stored_email(email)).fetch_optional(conn).await?)
}

/// 409 `email_taken` when the email already has an account.
pub async fn create_user(conn: &mut Conn, email: &str, name: &str, password_hash: &str, role: &str) -> Res<UserRow> {
    sqlx::query_as(crate::sql!(
        "insert into users (email, name, password_hash, role) values ($1, $2, $3, $4) returning {COLUMNS}"
    ))
    .bind(stored_email(email))
    .bind(name)
    .bind(password_hash)
    .bind(role)
    .fetch_one(conn)
    .await
    .map_err(email_taken)
}

/// A repeated email as its 409.
pub fn email_taken(error: sqlx::Error) -> ApiError {
    if is_unique_violation(&error) { ApiError::new(409, "email_taken") } else { error.into() }
}

/// Sets a new password and ends every session of that user.
pub async fn set_password(conn: &mut Conn, user_id: Uuid, password_hash: &str) -> Res<()> {
    sqlx::query("update users set password_hash = $2 where id = $1")
        .bind(user_id)
        .bind(password_hash)
        .execute(&mut *conn)
        .await?;
    sqlx::query("delete from sessions where user_id = $1").bind(user_id).execute(conn).await?;
    Ok(())
}

/// The migration that added users made one admin with an empty password hash and owned every existing row by it. This
/// completes that row from the env on boot. An admin that already has a password is left alone.
pub async fn bootstrap_owner(conn: &mut Conn, email: &str, name: &str, password_hash: &str) -> Res<()> {
    let pending: Option<Uuid> =
        sqlx::query_scalar("select id from users where role = 'admin' and password_hash = '' limit 1")
            .fetch_optional(&mut *conn)
            .await?;
    let Some(id) = pending else { return Ok(()) };
    if email.is_empty() || password_hash.is_empty() {
        return Err(ApiError::other(
            "Set MAGNETARY_OWNER_EMAIL and MAGNETARY_PASSWORD_HASH in .env to finish setting up the owner account.",
        ));
    }
    sqlx::query("update users set email = $2, password_hash = $3, name = coalesce(nullif($4, ''), name) where id = $1")
        .bind(id)
        .bind(stored_email(email))
        .bind(password_hash)
        .bind(name)
        .execute(conn)
        .await?;
    Ok(())
}
