//! The user's own labels for expenses and income, shown as #name (/api/money/tags).

use std::sync::LazyLock;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::{get, patch};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;
use uuid::Uuid;

use super::name_taken;
use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::schema::{Schema, object, string, uuid};
use crate::scope::Scope;
use crate::shared::text::js_trim;
use crate::sql;
use crate::web::{Body, created, id_param, no_content, ok};

#[derive(Clone, Debug, Serialize, FromRow)]
pub struct TagView {
    pub id: Uuid,
    pub name: String,
    /// How many of the user's transactions carry it.
    uses: i64,
}

const COLUMNS: &str = "id, name,
    (select count(*) from transactions t where t.user_id = tags.user_id and tags.id = any(t.tag_ids)) as uses";

pub async fn list_tags(conn: &mut Conn, scope: Scope) -> Res<Vec<TagView>> {
    Ok(sqlx::query_as(sql!("select {COLUMNS} from tags where user_id = $1 order by lower(name)"))
        .bind(scope.user_id)
        .fetch_all(conn)
        .await?)
}

/// What is shown after the #, so a leading # typed by habit is dropped.
fn tag_name() -> Schema {
    let clean = |value| match value {
        Value::String(name) => json!(js_trim(name.trim_start_matches('#'))),
        other => other,
    };
    string().trim().map(clean).pipe().min(1).max(40)
}

static TAG_CREATE: LazyLock<Schema> = LazyLock::new(|| object([("id", uuid().optional()), ("name", tag_name())]));
static TAG_PATCH: LazyLock<Schema> = LazyLock::new(|| object([("name", tag_name())]));

#[derive(Deserialize)]
struct TagInput {
    id: Option<Uuid>,
    name: String,
}

/// Mounted at /api/money/tags.
pub fn router() -> Router<Deps> {
    Router::new().route("/", get(list).post(create)).route("/{id}", patch(change).delete(remove))
}

async fn list(State(deps): State<Deps>, scope: Scope) -> Res<Response> {
    ok(list_tags(&mut *deps.db.acquire().await?, scope).await?)
}

/// The same id with the same name answers the stored tag; any other use of an id is a 409.
async fn replay(conn: &mut Conn, scope: Scope, wanted: &TagInput) -> Res<Option<TagView>> {
    let existing: Option<TagView> = sqlx::query_as(sql!("select {COLUMNS} from tags where id = $1 and user_id = $2"))
        .bind(wanted.id)
        .bind(scope.user_id)
        .fetch_optional(conn)
        .await?;
    match existing {
        Some(tag) if tag.name != wanted.name => Err(ApiError::new(409, "id_conflict")),
        found => Ok(found),
    }
}

async fn create(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let wanted: TagInput = body.parse(&TAG_CREATE)?;
    let mut conn = deps.db.acquire().await?;
    if let Some(repeated) = replay(&mut conn, scope, &wanted).await? {
        return created(repeated, false);
    }
    let inserted: Result<Option<TagView>, sqlx::Error> = sqlx::query_as(sql!(
        "insert into tags (id, user_id, name) values (coalesce($1, gen_random_uuid()), $2, $3)
         on conflict (id) do nothing returning {COLUMNS}"
    ))
    .bind(wanted.id)
    .bind(scope.user_id)
    .bind(&wanted.name)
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
    match replay(&mut conn, scope, &wanted).await? {
        Some(twin) => created(twin, false),
        None => Err(refused),
    }
}

async fn change(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>, body: Body) -> Res<Response> {
    let id = id_param(&id)?;
    let TagInput { name, .. } = body.parse(&TAG_PATCH)?;
    let view: Option<TagView> =
        sqlx::query_as(sql!("update tags set name = $3 where id = $1 and user_id = $2 returning {COLUMNS}"))
            .bind(id)
            .bind(scope.user_id)
            .bind(name)
            .fetch_optional(&mut *deps.db.acquire().await?)
            .await
            .map_err(name_taken)?;
    ok(view.ok_or_else(ApiError::not_found)?)
}

/// Deletes a tag and takes it off every transaction that carried it.
async fn remove(State(deps): State<Deps>, scope: Scope, Path(id): Path<String>) -> Res<Response> {
    let id = id_param(&id)?;
    let mut tx = deps.db.begin().await?;
    sqlx::query("select 1 from tags where id = $1 and user_id = $2 for update")
        .bind(id)
        .bind(scope.user_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(ApiError::not_found)?;
    for statement in [
        "update transactions set tag_ids = array_remove(tag_ids, $1) where $1 = any(tag_ids) and user_id = $2",
        "delete from tags where id = $1 and user_id = $2",
    ] {
        sqlx::query(statement).bind(id).bind(scope.user_id).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    no_content()
}
