//! What the expenses module reads of money's rows.

use std::collections::HashMap;

use sqlx::FromRow;
use uuid::Uuid;

use crate::db::Conn;
use crate::errors::Res;
use crate::scope::Scope;
use crate::shared::money::Currency;

#[derive(Clone, Debug, FromRow)]
pub struct ExpenseRow {
    pub id: Uuid,
    pub account_id: Uuid,
    pub category_id: Option<Uuid>,
    /// Positive, in the account's currency.
    pub amount_minor: i64,
    pub currency: Currency,
    pub date: String,
    pub note: String,
    pub bill_id: Option<Uuid>,
    pub month_bill_id: Option<Uuid>,
}

/// The `expense` rows dated from `from` to `to`, both included. Nothing else ever counts as spending.
pub async fn expenses_between(conn: &mut Conn, scope: Scope, from: &str, to: &str) -> Res<Vec<ExpenseRow>> {
    Ok(sqlx::query_as(
        "select t.id, t.account_id, t.category_id, abs(t.amount_minor) as amount_minor, a.currency, t.date::text,
           t.note, t.bill_id, t.month_bill_id
         from transactions t join accounts a on a.id = t.account_id
         where t.user_id = $1 and t.kind = 'expense' and t.date between $2::date and $3::date",
    )
    .bind(scope.user_id)
    .bind(from)
    .bind(to)
    .fetch_all(conn)
    .await?)
}

#[derive(Clone, Debug, FromRow)]
pub struct IncomeRow {
    pub id: Uuid,
    pub account_id: Uuid,
    pub category_id: Option<Uuid>,
    /// Positive, in the account's currency.
    pub amount_minor: i64,
    pub currency: Currency,
    pub date: String,
}

/// The `income` rows dated from `from` to `to`, both included. Nothing else ever counts as income.
pub async fn income_between(conn: &mut Conn, scope: Scope, from: &str, to: &str) -> Res<Vec<IncomeRow>> {
    Ok(sqlx::query_as(
        "select t.id, t.account_id, t.category_id, abs(t.amount_minor) as amount_minor, a.currency, t.date::text
         from transactions t join accounts a on a.id = t.account_id
         where t.user_id = $1 and t.kind = 'income' and t.date between $2::date and $3::date",
    )
    .bind(scope.user_id)
    .bind(from)
    .bind(to)
    .fetch_all(conn)
    .await?)
}

/// Every account's name by id, archived ones included.
pub async fn account_names(conn: &mut Conn, scope: Scope) -> Res<HashMap<Uuid, String>> {
    let rows: Vec<(Uuid, String)> =
        sqlx::query_as("select id, name from accounts where user_id = $1").bind(scope.user_id).fetch_all(conn).await?;
    Ok(rows.into_iter().collect())
}
