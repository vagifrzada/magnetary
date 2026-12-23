use crate::db::Conn;
use crate::errors::Res;
use crate::llm::LlmUsage;
use crate::scope::Scope;

/// The person's month, in their own time zone.
fn month_of(scope: Scope) -> String {
    scope.today()[..7].to_string()
}

/// Input plus output tokens the person used this month; 0 before their first call.
pub async fn month_tokens(conn: &mut Conn, scope: Scope) -> Res<i64> {
    let used: Option<i64> =
        sqlx::query_scalar("select input_tokens + output_tokens from llm_usage where user_id = $1 and month = $2")
            .bind(scope.user_id)
            .bind(month_of(scope))
            .fetch_optional(conn)
            .await?;
    Ok(used.unwrap_or(0))
}

/// Adds one model turn's tokens to the person's month.
pub async fn add_usage(conn: &mut Conn, scope: Scope, usage: LlmUsage) -> Res<()> {
    sqlx::query(
        "insert into llm_usage (user_id, month, input_tokens, output_tokens, requests) values ($1, $2, $3, $4, 1)
         on conflict (user_id, month) do update set
           input_tokens = llm_usage.input_tokens + excluded.input_tokens,
           output_tokens = llm_usage.output_tokens + excluded.output_tokens,
           requests = llm_usage.requests + 1",
    )
    .bind(scope.user_id)
    .bind(month_of(scope))
    .bind(usage.input_tokens)
    .bind(usage.output_tokens)
    .execute(conn)
    .await?;
    Ok(())
}
