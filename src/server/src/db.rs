//! The connection pool and the migrations.
//!
//! Services take `&mut PgConnection`, so they work the same on a pooled connection and inside a transaction
//! (`&mut *tx`). Never take a second connection from the pool while holding one.

use std::time::Duration;

use include_dir::{Dir, include_dir};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use sqlx::postgres::PgPoolOptions;
use sqlx::{AssertSqlSafe, Connection, PgConnection, PgPool};

use crate::errors::{ApiError, Res};

pub type Conn = PgConnection;

/// SQL put together from constants (column lists). Values always go through `$1` binds, never into the text.
#[macro_export]
macro_rules! sql {
    ($($part:tt)*) => { ::sqlx::AssertSqlSafe(format!($($part)*)) };
}

/// The first query opens the first connection, so a tool that needs no database runs without one.
pub fn connect(url: &str) -> Res<PgPool> {
    Ok(PgPoolOptions::new().max_connections(10).acquire_timeout(Duration::from_secs(10)).connect_lazy(url)?)
}

static MIGRATIONS: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/migrations");

#[derive(Deserialize)]
struct Journal {
    entries: Vec<Entry>,
}

#[derive(Deserialize)]
struct Entry {
    when: i64,
    tag: String,
}

/// Applies every pending migration in one transaction, in the order of `migrations/journal.json`. What was applied is
/// kept in `drizzle.__drizzle_migrations`, the table the first (TypeScript) server used, so its databases carry on.
pub async fn run_migrations(conn: &mut Conn) -> Res<()> {
    run_migrations_through(conn, None).await
}

/// `run_migrations`, stopping after the migration `last` (its tag) when given.
pub async fn run_migrations_through(conn: &mut Conn, last: Option<&str>) -> Res<()> {
    let journal = MIGRATIONS.get_file("journal.json").expect("migrations/journal.json is built in");
    let journal: Journal = serde_json::from_slice(journal.contents()).map_err(ApiError::other)?;
    let mut tx = conn.begin().await?;
    sqlx::raw_sql(
        "create schema if not exists drizzle;
         create table if not exists drizzle.__drizzle_migrations
           (id serial primary key, hash text not null, created_at bigint);",
    )
    .execute(&mut *tx)
    .await?;
    let applied: Option<i64> =
        sqlx::query_scalar("select max(created_at) from drizzle.__drizzle_migrations").fetch_one(&mut *tx).await?;
    for Entry { when, tag } in journal.entries {
        if applied.is_none_or(|applied| applied < when) {
            let file = MIGRATIONS
                .get_file(format!("{tag}.sql"))
                .and_then(|file| file.contents_utf8())
                .ok_or_else(|| ApiError::other(format!("migrations/{tag}.sql is missing")))?;
            for statement in file.split("--> statement-breakpoint") {
                sqlx::raw_sql(AssertSqlSafe(statement.to_string()))
                    .execute(&mut *tx)
                    .await
                    .map_err(|error| ApiError::other(format!("migration {tag} failed: {error}")))?;
            }
            let hash: String = Sha256::digest(file).iter().map(|byte| format!("{byte:02x}")).collect();
            sqlx::query("insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)")
                .bind(hash)
                .bind(when)
                .execute(&mut *tx)
                .await?;
        }
        if last == Some(tag.as_str()) {
            break;
        }
    }
    tx.commit().await?;
    Ok(())
}
