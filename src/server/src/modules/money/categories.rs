//! Categories and their monthly limits (/api/money/categories).

use std::sync::LazyLock;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::{get, patch};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

use super::name_taken;
use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::schema::{
    Schema, boolean, both_or_neither, display_currency, given_together, nullable, object, one_of,
    positive_money_string, string, uuid,
};
use crate::scope::Scope;
use crate::shared::money::{Currency, optional_amount_to_minor};
use crate::sql;
use crate::web::{Body, Query, created, id_param, no_content, ok};

/// `kind` is `expense`, `income`, `both` or `system` (Unrecorded).
#[derive(Clone, Debug, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct CategoryView {
    pub id: Uuid,
    pub name: String,
    pub kind: String,
    pub limit_minor: Option<i64>,
    pub limit_currency: Option<Currency>,
    pub position: i32,
    pub archived: bool,
}

const COLUMNS: &str = "id, name, kind::text, limit_minor, limit_currency, position, archived";

/// True when a category of this kind can be put on an expense or an income: its own kind, or `both`.
pub fn category_fits(kind: &str, row_kind: &str) -> bool {
    (row_kind == "expense" || row_kind == "income") && category_covers(kind, row_kind)
}

/// True when everything a category of kind `from` can hold may move to one of kind `to` (when it is deleted).
fn category_covers(to: &str, from: &str) -> bool {
    to == from || to == "both"
}

/// Every category, archived and system ones included, by position.
pub async fn list_category_views(conn: &mut Conn, scope: Scope) -> Res<Vec<CategoryView>> {
    Ok(sqlx::query_as(sql!("select {COLUMNS} from categories where user_id = $1 order by position"))
        .bind(scope.user_id)
        .fetch_all(conn)
        .await?)
}

const LIMIT_MESSAGE: &str = "Set both the limit amount and its currency, or neither.";

fn category_name() -> Schema {
    string().trim().min(1).max(40)
}

fn category_kind() -> Schema {
    one_of(&["expense", "income", "both"])
}

static CATEGORY_CREATE: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("id", uuid().optional()),
        ("name", category_name()),
        ("kind", category_kind()),
        ("limitAmount", positive_money_string().nullable().optional()),
        ("limitCurrency", display_currency().nullable().optional()),
    ])
    .rule(both_or_neither("limitAmount", "limitCurrency", LIMIT_MESSAGE))
});

static CATEGORY_PATCH: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("name", category_name()),
        ("kind", category_kind()),
        ("limitAmount", positive_money_string().nullable()),
        ("limitCurrency", display_currency().nullable()),
        ("archived", boolean()),
    ])
    .strict()
    .partial()
    .rule(given_together("limitAmount", "limitCurrency", LIMIT_MESSAGE))
});

/// Where a deleted category's transactions and bills move; needed only while something still uses it.
static DELETE_QUERY: LazyLock<Schema> = LazyLock::new(|| object([("moveTo", uuid().optional())]));

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CategoryCreate {
    id: Option<Uuid>,
    name: String,
    kind: String,
    limit_amount: Option<String>,
    limit_currency: Option<Currency>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CategoryPatch {
    name: Option<String>,
    kind: Option<String>,
    #[serde(default, deserialize_with = "nullable")]
    limit_amount: Option<Option<String>>,
    #[serde(default, deserialize_with = "nullable")]
    limit_currency: Option<Option<Currency>>,
    archived: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeleteQuery {
    move_to: Option<Uuid>,
}

/// Mounted at /api/money/categories.
pub fn router() -> Router<Deps> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/{id}", patch(change).delete(remove))
        .route("/{id}/usage", get(usage))
}

async fn find(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<Option<CategoryView>> {
    Ok(sqlx::query_as(sql!("select {COLUMNS} from categories where id = $1 and user_id = $2"))
        .bind(id)
        .bind(scope.user_id)
        .fetch_optional(conn)
        .await?)
}

async fn list(State(deps): State<Deps>, scope: Scope, query: Query) -> Res<Response> {
    let mut views = list_category_views(&mut *deps.db.acquire().await?, scope).await?;
    if query.get("all") != Some("1") {
        views.retain(|category| !category.archived);
    }
    ok(views)
}

async fn create(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let body: CategoryCreate = body.parse(&CATEGORY_CREATE)?;
    let limit_minor = optional_amount_to_minor(body.limit_amount.as_deref(), "limitAmount")?;
    let mut conn = deps.db.acquire().await?;
    // The same id with the same body answers the stored row; any other use of an id is a 409.
    let replay = async |conn: &mut Conn| -> Res<Option<CategoryView>> {
        let Some(id) = body.id else { return Ok(None) };
        let existing = find(conn, scope, id).await?;
        let same = existing.as_ref().is_none_or(|existing| {
            existing.name == body.name
                && existing.kind == body.kind
                && existing.limit_minor == limit_minor
                && existing.limit_currency == body.limit_currency
        });
        if same { Ok(existing) } else { Err(ApiError::new(409, "id_conflict")) }
    };
    if let Some(repeated) = replay(&mut conn).await? {
        return created(repeated, false);
    }
    let inserted: Result<Option<CategoryView>, sqlx::Error> = sqlx::query_as(sql!(
        "insert into categories (id, user_id, name, kind, limit_minor, limit_currency, position)
         values (coalesce($1, gen_random_uuid()), $2, $3, $4::category_kind, $5, $6,
           (select coalesce(max(position), -1) + 1 from categories where user_id = $2))
         on conflict (id) do nothing returning {COLUMNS}"
    ))
    .bind(body.id)
    .bind(scope.user_id)
    .bind(&body.name)
    .bind(&body.kind)
    .bind(limit_minor)
    .bind(body.limit_currency)
    .fetch_optional(&mut *conn)
    .await;
    let refused = match inserted {
        Ok(Some(view)) => return created(view, true),
        // The id is another user's, unless a twin request won.
        Ok(None) => ApiError::new(409, "id_conflict"),
        Err(error) => name_taken(error),
    };
    // A twin request with the same id may have stored its row between the check above and the insert; either unique
    // index can be the one that says so.
    match replay(&mut conn).await? {
        Some(twin) => created(twin, false),
        None => Err(refused),
    }
}

/// True while something of a kind the category would stop holding still uses it: expenses (as main or extra category)
/// and bills when it stops being an expense category, incomes when it stops being an income one.
async fn used_by_dropped_kind(conn: &mut Conn, scope: Scope, id: Uuid, from: &str, to: &str) -> Res<bool> {
    let dropped: Vec<&str> = ["expense", "income"]
        .into_iter()
        .filter(|kind| category_covers(from, kind) && !category_covers(to, kind))
        .collect();
    Ok(sqlx::query_scalar(
        "select exists (select 1 from transactions where user_id = $2 and kind::text = any($3)
             and (category_id = $1 or extra_category_ids @> array[$1]))
           or ('expense' = any($3) and (
             exists (select 1 from bills where category_id = $1 and user_id = $2)
             or exists (select 1 from month_bills where category_id = $1 and user_id = $2)))",
    )
    .bind(id)
    .bind(scope.user_id)
    .bind(dropped)
    .fetch_one(conn)
    .await?)
}

/// A category may change kind (409 `kind_in_use` while rows of the kind it drops still use it).
async fn change(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, body: Body) -> Res<Response> {
    let id = id_param(&id)?;
    let mut conn = deps.db.acquire().await?;
    let existing = find(&mut conn, scope, id).await?.ok_or_else(ApiError::not_found)?;
    if existing.kind == "system" {
        return Err(ApiError::new(400, "system_category"));
    }
    let patch: CategoryPatch = body.parse(&CATEGORY_PATCH)?;
    let mut new_limit = patch.limit_amount.is_some();
    let mut limit_minor = optional_amount_to_minor(patch.limit_amount.flatten().as_deref(), "limitAmount")?;
    let mut limit_currency = patch.limit_currency.flatten();
    if let Some(kind) = patch.kind.as_deref().filter(|kind| *kind != existing.kind) {
        if used_by_dropped_kind(&mut conn, scope, id, &existing.kind, kind).await? {
            return Err(ApiError::new(409, "kind_in_use"));
        }
        // Only an expense category has a limit.
        if kind == "income" {
            (new_limit, limit_minor, limit_currency) = (true, None, None);
        }
    }
    let view: CategoryView = sqlx::query_as(sql!(
        "update categories set name = coalesce($3, name), kind = coalesce($4::category_kind, kind),
           archived = coalesce($5, archived), limit_minor = case when $6 then $7 else limit_minor end,
           limit_currency = case when $6 then $8 else limit_currency end
         where id = $1 and user_id = $2 returning {COLUMNS}"
    ))
    .bind(id)
    .bind(scope.user_id)
    .bind(patch.name)
    .bind(patch.kind)
    .bind(patch.archived)
    .bind(new_limit)
    .bind(limit_minor)
    .bind(limit_currency)
    .fetch_one(&mut *conn)
    .await
    .map_err(name_taken)?;
    ok(view)
}

/// What still uses a category.
#[derive(Serialize, FromRow)]
struct CategoryUsage {
    /// As their category or an extra one.
    transactions: i64,
    /// Recurring ones and month rows together.
    bills: i64,
}

async fn usage_of(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<CategoryUsage> {
    Ok(sqlx::query_as(
        "select
           (select count(*) from transactions
            where user_id = $2 and (category_id = $1 or extra_category_ids @> array[$1])) as transactions,
           (select count(*) from bills where category_id = $1 and user_id = $2)
             + (select count(*) from month_bills where category_id = $1 and user_id = $2) as bills",
    )
    .bind(id)
    .bind(scope.user_id)
    .fetch_one(conn)
    .await?)
}

async fn usage(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    let id = id_param(&id)?;
    let mut conn = deps.db.acquire().await?;
    find(&mut conn, scope, id).await?.ok_or_else(ApiError::not_found)?;
    ok(usage_of(&mut conn, scope, id).await?)
}

/// Deletes an archived category for good. While transactions or bills still use it they move to `?moveTo=`, an active
/// category that holds the same kinds (its own or `both`), in the same database transaction; without one the answer is
/// 409 `in_use`.
async fn remove(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, query: Query) -> Res<Response> {
    let id = id_param(&id)?;
    let DeleteQuery { move_to } = query.parse(&DELETE_QUERY)?;
    let mut tx = deps.db.begin().await?;
    let existing: CategoryView =
        sqlx::query_as(sql!("select {COLUMNS} from categories where id = $1 and user_id = $2 for update"))
            .bind(id)
            .bind(scope.user_id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(ApiError::not_found)?;
    if existing.kind == "system" {
        return Err(ApiError::new(400, "system_category"));
    }
    if !existing.archived {
        return Err(ApiError::new(409, "not_archived"));
    }
    let usage = usage_of(&mut tx, scope, id).await?;
    if usage.transactions + usage.bills > 0 {
        let move_to = move_to.ok_or_else(|| ApiError::new(409, "in_use"))?;
        find(&mut tx, scope, move_to)
            .await?
            .filter(|target| target.id != id && !target.archived && category_covers(&target.kind, &existing.kind))
            .ok_or_else(|| ApiError::new(400, "bad_move_target"))?;
        for statement in [
            // An extra category moves too, unless the row already has the new one (as its own or an extra): then it
            // just goes.
            "update transactions set extra_category_ids =
               case when category_id = $3 or $3 = any(extra_category_ids) then array_remove(extra_category_ids, $1)
                 else array_replace(extra_category_ids, $1, $3) end
             where extra_category_ids @> array[$1] and user_id = $2",
            "update transactions set category_id = $3, extra_category_ids = array_remove(extra_category_ids, $3)
             where category_id = $1 and user_id = $2",
            "update bills set category_id = $3 where category_id = $1 and user_id = $2",
            "update month_bills set category_id = $3 where category_id = $1 and user_id = $2",
        ] {
            sqlx::query(statement).bind(id).bind(scope.user_id).bind(move_to).execute(&mut *tx).await?;
        }
    }
    sqlx::query("delete from categories where id = $1 and user_id = $2")
        .bind(id)
        .bind(scope.user_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    no_content()
}
