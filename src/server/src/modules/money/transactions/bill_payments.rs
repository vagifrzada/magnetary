//! The expenses that paid bills, for the expenses module.

use std::collections::HashMap;

use serde::Serialize;
use sqlx::FromRow;
use uuid::Uuid;

use crate::db::Conn;
use crate::errors::Res;
use crate::scope::Scope;
use crate::shared::money::Currency;

/// The expense that paid a month row, in the paying account's currency (the amount is negative, as stored).
#[derive(Clone, Debug, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct BillPayment {
    pub transaction_id: Uuid,
    pub account_id: Uuid,
    pub amount_minor: i64,
    pub currency: Currency,
    pub date: String,
}

/// A payment with the row or month it paid.
#[derive(FromRow)]
struct Paid<T> {
    #[sqlx(flatten)]
    payment: BillPayment,
    paid: T,
}

/// Keyed by month row id.
pub async fn month_bill_payments(
    conn: &mut Conn,
    scope: Scope,
    month_bill_ids: &[Uuid],
) -> Res<HashMap<Uuid, BillPayment>> {
    if month_bill_ids.is_empty() {
        return Ok(HashMap::new());
    }
    let rows: Vec<Paid<Uuid>> = sqlx::query_as(
        "select t.id as transaction_id, t.account_id, t.amount_minor, a.currency, t.date::text, t.month_bill_id as paid
         from transactions t join accounts a on a.id = t.account_id
         where t.user_id = $1 and t.month_bill_id = any($2)",
    )
    .bind(scope.user_id)
    .bind(month_bill_ids)
    .fetch_all(conn)
    .await?;
    Ok(rows.into_iter().map(|row| (row.paid, row.payment)).collect())
}

/// Every payment of one bill with the month it paid, newest month first.
pub async fn bill_payment_history(conn: &mut Conn, scope: Scope, bill_id: Uuid) -> Res<Vec<(BillPayment, String)>> {
    let rows: Vec<Paid<String>> = sqlx::query_as(
        "select t.id as transaction_id, t.account_id, t.amount_minor, a.currency, t.date::text, t.bill_month as paid
         from transactions t join accounts a on a.id = t.account_id
         where t.user_id = $1 and t.bill_id = $2 and t.bill_month is not null
         order by t.bill_month desc",
    )
    .bind(scope.user_id)
    .bind(bill_id)
    .fetch_all(conn)
    .await?;
    Ok(rows.into_iter().map(|row| (row.payment, row.paid)).collect())
}

/// Deletes the expense that paid a month row; true when there was one.
pub async fn delete_month_bill_payment(conn: &mut Conn, scope: Scope, month_bill_id: Uuid) -> Res<bool> {
    let deleted = sqlx::query("delete from transactions where user_id = $1 and month_bill_id = $2")
        .bind(scope.user_id)
        .bind(month_bill_id)
        .execute(conn)
        .await?;
    Ok(deleted.rows_affected() > 0)
}
