//! A user's first categories, and the system category every user has.

use sqlx::Connection;
use uuid::Uuid;

use crate::db::Conn;
use crate::errors::{ApiError, Res};
use crate::scope::Scope;

const EXPENSE_CATEGORIES: [&str; 12] = [
    "Groceries",
    "Eating out",
    "Transportation",
    "Housing & utilities",
    "Subscriptions",
    "Health",
    "Shopping",
    "Entertainment",
    "Travel",
    "Gifts",
    "Fees & taxes",
    "Other",
];
const INCOME_CATEGORIES: [&str; 4] = ["Salary", "Business", "Crypto income", "Other income"];
const SYSTEM_CATEGORY: &str = "Unrecorded";

/// One user's categories. Safe to run on every boot, and never undoes the user's renames or deletions. It always makes
/// sure the system category exists (found by kind, so a rename is kept). The default expense and income categories are
/// added only on a first install: while the user has no expense or income category at all.
pub async fn seed_categories(conn: &mut Conn, scope: Scope) -> Res<()> {
    let mut tx = conn.begin().await?;
    let (owned, system, last): (bool, bool, Option<i32>) = sqlx::query_as(
        "select coalesce(bool_or(kind <> 'system'), false), coalesce(bool_or(kind = 'system'), false), max(position)
         from categories where user_id = $1",
    )
    .bind(scope.user_id)
    .fetch_one(&mut *tx)
    .await?;
    let mut rows: Vec<(&str, &str)> = vec![];
    if !owned {
        rows.extend(EXPENSE_CATEGORIES.map(|name| ("expense", name)));
        rows.extend(INCOME_CATEGORIES.map(|name| ("income", name)));
    }
    if !system {
        rows.push(("system", SYSTEM_CATEGORY));
    }
    for (position, (kind, name)) in (last.unwrap_or(-1) + 1..).zip(rows) {
        sqlx::query("insert into categories (user_id, name, kind, position) values ($1, $2, $3::category_kind, $4)")
            .bind(scope.user_id)
            .bind(name)
            .bind(kind)
            .bind(position)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// The id of the system category that holds amounts nobody categorized.
pub async fn unrecorded_id(conn: &mut Conn, scope: Scope) -> Res<Uuid> {
    sqlx::query_scalar("select id from categories where user_id = $1 and kind = 'system'")
        .bind(scope.user_id)
        .fetch_optional(conn)
        .await?
        .ok_or_else(|| ApiError::other("The Unrecorded category is missing. Run the server's seed command."))
}
