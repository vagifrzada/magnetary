//! Fill from template.

use uuid::Uuid;

use super::lists::{TemplateToDo, ensure_day, insert_missing_day_rows};
use super::sub_items::unticked;
use crate::db::Conn;
use crate::errors::{ApiError, Res};
use crate::lists::EnsureMode;
use crate::scope::Scope;

/// Pours a template's to-dos onto `date` by hand, whatever its schedule, switch or the items' starts: the items not
/// archived, in their order. Items already on the day are skipped; dropped ones, and the day's archived ones, come
/// back where they were, unticked.
/// Answers how many to-dos were added or brought back. The day is stored first, so a future day is stored too.
pub async fn fill_from_template(conn: &mut Conn, scope: Scope, date: &str, today: &str, template_id: Uuid) -> Res<u64> {
    if date < today {
        return Err(ApiError::new(400, "day_in_past"));
    }
    let archived: Option<bool> = sqlx::query_scalar(
        "select archived_at is not null from checklist_templates
         where user_id = $1 and id = $2 and deleted_at is null",
    )
    .bind(scope.user_id)
    .bind(template_id)
    .fetch_optional(&mut *conn)
    .await?;
    if archived.ok_or_else(ApiError::not_found)? {
        return Err(ApiError::new(409, "template_archived"));
    }

    ensure_day(conn, scope, date, today, EnsureMode::Act).await?;
    let to_dos: Vec<TemplateToDo> = sqlx::query_as(
        "select id as template_item_id, text, sub_items from checklist_template_items
         where user_id = $1 and template_id = $2 and archived_at is null and deleted_at is null
         order by position, id",
    )
    .bind(scope.user_id)
    .bind(template_id)
    .fetch_all(&mut *conn)
    .await?;
    let mut added = insert_missing_day_rows(conn, scope, date, &to_dos).await?;
    for to_do in &to_dos {
        // A to-do that comes back comes back as the template has it now, with nothing ticked.
        let back = sqlx::query(
            "update day_items set dropped_at = null, archived_for = null, completed_on = null, completed_at = null,
                    sub_items = $4
             where user_id = $1 and created_for = $2::date and template_item_id = $3
               and (dropped_at is not null or archived_for is not null)",
        )
        .bind(scope.user_id)
        .bind(date)
        .bind(to_do.template_item_id)
        .bind(serde_json::json!(unticked(&to_do.sub_items)))
        .execute(&mut *conn)
        .await?;
        added += back.rows_affected();
    }
    Ok(added)
}
