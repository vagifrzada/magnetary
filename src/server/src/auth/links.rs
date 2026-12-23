//! One-time links: an invite (no user until it is used) or a password reset for one user.

use chrono::{DateTime, Duration, Utc};
use uuid::Uuid;

use super::sessions::{hash_token, new_token};
use crate::db::Conn;
use crate::errors::{ApiError, Res};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LinkKind {
    Invite,
    Reset,
}

impl LinkKind {
    pub fn name(self) -> &'static str {
        match self {
            LinkKind::Invite => "invite",
            LinkKind::Reset => "reset",
        }
    }

    fn ttl(self) -> Duration {
        match self {
            LinkKind::Invite => Duration::days(7),
            LinkKind::Reset => Duration::days(1),
        }
    }
}

/// Stores a new one-time link and returns its token (only the hash is kept).
pub async fn create_link(
    conn: &mut Conn,
    kind: LinkKind,
    user_id: Option<Uuid>,
    created_by: Uuid,
    now: DateTime<Utc>,
) -> Res<String> {
    let token = new_token();
    sqlx::query(
        "insert into auth_links (kind, token_hash, user_id, created_by, expires_at) values ($1, $2, $3, $4, $5)",
    )
    .bind(kind.name())
    .bind(hash_token(&token))
    .bind(user_id)
    .bind(created_by)
    .bind(now + kind.ttl())
    .execute(conn)
    .await?;
    Ok(token)
}

/// The kind and user of a link while it can still be used, else None (unknown, used or expired).
pub async fn peek_link(conn: &mut Conn, token: &str, now: DateTime<Utc>) -> Res<Option<(String, Option<Uuid>)>> {
    let query = sqlx::query_as(
        "select kind, user_id from auth_links where token_hash = $1 and used_at is null and expires_at > $2",
    );
    Ok(query.bind(hash_token(token)).bind(now).fetch_optional(conn).await?)
}

/// Locks a usable link of `kind` and marks it used, answering its id and user. Call inside a transaction: a failure
/// after it rolls the use back. 410 `link_expired` when it is unknown, used, expired or another kind.
pub async fn consume_link(tx: &mut Conn, token: &str, kind: LinkKind, now: DateTime<Utc>) -> Res<(Uuid, Option<Uuid>)> {
    let row: Option<(Uuid, Option<Uuid>)> = sqlx::query_as(
        "select id, user_id from auth_links
         where token_hash = $1 and used_at is null and expires_at > $2 and kind = $3 for update",
    )
    .bind(hash_token(token))
    .bind(now)
    .bind(kind.name())
    .fetch_optional(&mut *tx)
    .await?;
    let link = row.ok_or_else(|| ApiError::new(410, "link_expired"))?;
    sqlx::query("update auth_links set used_at = $2 where id = $1").bind(link.0).bind(now).execute(tx).await?;
    Ok(link)
}
