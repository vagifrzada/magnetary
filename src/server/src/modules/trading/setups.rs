//! Position sizes kept from the calculator, the plan of a trade not closed yet. The page does the math; a row only holds
//! what was typed and the costs it was worked out with, so its figures stay as they were.

use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::Value;
use sqlx::FromRow;
use sqlx::types::Json;
use uuid::Uuid;

use super::schemas::SetupCreate;
use crate::clock::iso;
use crate::db::Conn;
use crate::errors::{ApiError, Res};
use crate::scope::Scope;
use crate::sql;

const SETUP: &str = "id, inputs, costs, created_at";

#[derive(FromRow)]
struct SetupRow {
    id: Uuid,
    inputs: Json<Value>,
    costs: Json<Value>,
    created_at: DateTime<Utc>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupView {
    id: Uuid,
    created_at: String,
    inputs: Value,
    costs: Value,
}

impl From<SetupRow> for SetupView {
    fn from(row: SetupRow) -> SetupView {
        SetupView { id: row.id, created_at: iso(row.created_at), inputs: row.inputs.0, costs: row.costs.0 }
    }
}

/// Newest first.
pub async fn list_setups(conn: &mut Conn, scope: Scope) -> Res<Vec<SetupView>> {
    let rows: Vec<SetupRow> =
        sqlx::query_as(sql!("select {SETUP} from trading_setups where user_id = $1 order by created_at desc, id"))
            .bind(scope.user_id)
            .fetch_all(conn)
            .await?;
    Ok(rows.into_iter().map(SetupView::from).collect())
}

/// Keeps a setup. The flag is false when the same id was posted before with the same body; another body, or an id that
/// is someone else's, is 409 `id_conflict`.
pub async fn create_setup(conn: &mut Conn, scope: Scope, setup: SetupCreate) -> Res<(SetupView, bool)> {
    let id = setup.id.unwrap_or_else(Uuid::new_v4);
    let inserted: Option<SetupRow> = sqlx::query_as(sql!(
        "insert into trading_setups (id, user_id, inputs, costs, created_at) values ($1, $2, $3, $4, $5)
         on conflict (id) do nothing returning {SETUP}"
    ))
    .bind(id)
    .bind(scope.user_id)
    .bind(Json(&setup.inputs))
    .bind(Json(&setup.costs))
    .bind(scope.now())
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(row) = inserted {
        return Ok((row.into(), true));
    }
    let stored: Option<SetupRow> =
        sqlx::query_as(sql!("select {SETUP} from trading_setups where user_id = $1 and id = $2"))
            .bind(scope.user_id)
            .bind(id)
            .fetch_optional(conn)
            .await?;
    match stored {
        Some(row) if row.inputs.0 == setup.inputs && row.costs.0 == setup.costs => Ok((row.into(), false)),
        _ => Err(ApiError::new(409, "id_conflict")),
    }
}

pub async fn delete_setup(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<()> {
    let deleted = sqlx::query("delete from trading_setups where user_id = $1 and id = $2")
        .bind(scope.user_id)
        .bind(id)
        .execute(conn)
        .await?;
    if deleted.rows_affected() == 0 { Err(ApiError::not_found()) } else { Ok(()) }
}

pub async fn clear_setups(conn: &mut Conn, scope: Scope) -> Res<()> {
    sqlx::query("delete from trading_setups where user_id = $1").bind(scope.user_id).execute(conn).await?;
    Ok(())
}
