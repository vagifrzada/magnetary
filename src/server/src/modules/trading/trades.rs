//! The results and the days' notes.

use serde::Serialize;
use serde_json::json;
use sqlx::{Connection, FromRow};
use uuid::Uuid;

use super::images::images_of;
use super::schemas::{TradeCreate, TradePatch};
use crate::db::Conn;
use crate::errors::{ApiError, Res};
use crate::scope::Scope;
use crate::shared::money::{amount_to_minor, optional_amount_to_minor};
use crate::sql;

const TRADE: &str = "id, date::text as date, symbol, side, pnl_minor, fee_minor, margin_minor, leverage, note,
    array(select i.id from trade_images i where i.trade_id = trades.id and i.user_id = trades.user_id
          order by i.created_at, i.id) as image_ids";

/// One result in USD cents: a trade, or a whole day's (no coin, no side).
#[derive(Clone, Debug, PartialEq, FromRow)]
pub struct TradeRow {
    pub id: Uuid,
    pub date: String,
    pub symbol: Option<String>,
    pub side: Option<String>,
    pub pnl_minor: i64,
    pub fee_minor: i64,
    pub margin_minor: Option<i64>,
    pub leverage: Option<i32>,
    pub note: String,
    /// In the order they were added.
    pub image_ids: Vec<Uuid>,
}

impl TradeRow {
    /// The result after fees: what every figure counts.
    pub fn net(&self) -> i64 {
        self.pnl_minor - self.fee_minor
    }

    /// The row as it may be stored: a trade has a side, a whole day has neither side, margin nor leverage, and nothing
    /// is dated after the person's today.
    fn checked(mut self, scope: Scope) -> Res<TradeRow> {
        if self.date > scope.today() {
            return Err(ApiError::new(400, "future_date"));
        }
        if self.symbol.is_none() {
            (self.side, self.margin_minor, self.leverage) = (None, None, None);
        } else if self.side.is_none() {
            let issues = json!([{ "path": ["side"], "message": "Pick long or short." }]);
            return Err(ApiError::with(400, "validation", issues));
        }
        Ok(self)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TradeView {
    id: Uuid,
    date: String,
    symbol: Option<String>,
    side: Option<String>,
    pnl_minor: i64,
    fee_minor: i64,
    net_minor: i64,
    margin_minor: Option<i64>,
    leverage: Option<i32>,
    note: String,
    image_ids: Vec<Uuid>,
}

impl From<TradeRow> for TradeView {
    fn from(row: TradeRow) -> TradeView {
        TradeView {
            net_minor: row.net(),
            id: row.id,
            date: row.date,
            symbol: row.symbol,
            side: row.side,
            pnl_minor: row.pnl_minor,
            fee_minor: row.fee_minor,
            margin_minor: row.margin_minor,
            leverage: row.leverage,
            note: row.note,
            image_ids: row.image_ids,
        }
    }
}

/// The results dated from `from` to `to`, both inclusive, oldest day first and each day's in the order they were added.
pub async fn trades_between(conn: &mut Conn, scope: Scope, from: &str, to: &str) -> Res<Vec<TradeRow>> {
    Ok(sqlx::query_as(sql!(
        "select {TRADE} from trades where user_id = $1 and date between $2::date and $3::date
         order by trades.date, created_at, id"
    ))
    .bind(scope.user_id)
    .bind(from)
    .bind(to)
    .fetch_all(conn)
    .await?)
}

/// What a range came to in USD cents; None without a result.
pub async fn net_between(conn: &mut Conn, scope: Scope, from: &str, to: &str) -> Res<Option<i64>> {
    Ok(sqlx::query_scalar(
        "select sum(pnl_minor - fee_minor)::bigint from trades
         where user_id = $1 and date between $2::date and $3::date",
    )
    .bind(scope.user_id)
    .bind(from)
    .bind(to)
    .fetch_one(conn)
    .await?)
}

/// The coins traded most, for the form's shortcuts.
pub async fn usual_coins(conn: &mut Conn, scope: Scope) -> Res<Vec<String>> {
    Ok(sqlx::query_scalar(
        "select symbol from trades where user_id = $1 and symbol is not null
         group by symbol order by count(*) desc, max(date) desc, symbol limit 8",
    )
    .bind(scope.user_id)
    .fetch_all(conn)
    .await?)
}

async fn find_trade(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<Option<TradeRow>> {
    Ok(sqlx::query_as(sql!("select {TRADE} from trades where user_id = $1 and id = $2"))
        .bind(scope.user_id)
        .bind(id)
        .fetch_optional(conn)
        .await?)
}

/// Adds a result. The flag is false when the same id was posted before with the same body; another body, or an id that
/// is someone else's, is 409 `id_conflict`.
pub async fn create_trade(conn: &mut Conn, scope: Scope, trade: TradeCreate) -> Res<(TradeView, bool)> {
    let row = TradeRow {
        id: trade.id.unwrap_or_else(Uuid::new_v4),
        date: trade.date,
        symbol: trade.symbol,
        side: trade.side,
        pnl_minor: amount_to_minor(&trade.pnl, "pnl")?,
        fee_minor: optional_amount_to_minor(trade.fee.as_deref(), "fee")?.unwrap_or(0),
        margin_minor: optional_amount_to_minor(trade.margin.as_deref(), "margin")?,
        leverage: trade.leverage,
        note: trade.note,
        image_ids: vec![],
    }
    .checked(scope)?;
    let inserted: Option<TradeRow> = sqlx::query_as(sql!(
        "insert into trades (id, user_id, date, symbol, side, pnl_minor, fee_minor, margin_minor, leverage, note)
         values ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10)
         on conflict (id) do nothing returning {TRADE}"
    ))
    .bind(row.id)
    .bind(scope.user_id)
    .bind(&row.date)
    .bind(&row.symbol)
    .bind(&row.side)
    .bind(row.pnl_minor)
    .bind(row.fee_minor)
    .bind(row.margin_minor)
    .bind(row.leverage)
    .bind(&row.note)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(stored) = inserted {
        return Ok((stored.into(), true));
    }
    match find_trade(conn, scope, row.id).await? {
        // Its images came after it, so they don't make it another trade.
        Some(stored) if TradeRow { image_ids: vec![], ..stored.clone() } == row => Ok((stored.into(), false)),
        _ => Err(ApiError::new(409, "id_conflict")),
    }
}

pub async fn patch_trade(conn: &mut Conn, scope: Scope, id: Uuid, patch: TradePatch) -> Res<TradeView> {
    let mut tx = conn.begin().await?;
    let mut row: TradeRow =
        sqlx::query_as(sql!("select {TRADE} from trades where user_id = $1 and id = $2 for update"))
            .bind(scope.user_id)
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(ApiError::not_found)?;
    row.date = patch.date.unwrap_or(row.date);
    row.symbol = patch.symbol.unwrap_or(row.symbol);
    row.side = patch.side.unwrap_or(row.side);
    if let Some(pnl) = &patch.pnl {
        row.pnl_minor = amount_to_minor(pnl, "pnl")?;
    }
    if let Some(fee) = &patch.fee {
        row.fee_minor = amount_to_minor(fee, "fee")?;
    }
    if let Some(margin) = &patch.margin {
        row.margin_minor = optional_amount_to_minor(margin.as_deref(), "margin")?;
    }
    row.leverage = patch.leverage.unwrap_or(row.leverage);
    row.note = patch.note.unwrap_or(row.note);
    let row = row.checked(scope)?;
    sqlx::query(
        "update trades set date = $3::date, symbol = $4, side = $5, pnl_minor = $6, fee_minor = $7, margin_minor = $8,
                leverage = $9, note = $10
         where user_id = $1 and id = $2",
    )
    .bind(scope.user_id)
    .bind(id)
    .bind(&row.date)
    .bind(&row.symbol)
    .bind(&row.side)
    .bind(row.pnl_minor)
    .bind(row.fee_minor)
    .bind(row.margin_minor)
    .bind(row.leverage)
    .bind(&row.note)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(row.into())
}

/// Deletes a result and answers the images it had, whose files are now unused.
pub async fn delete_trade(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<Vec<Uuid>> {
    let images = images_of(conn, scope, id).await?;
    let deleted = sqlx::query("delete from trades where user_id = $1 and id = $2")
        .bind(scope.user_id)
        .bind(id)
        .execute(conn)
        .await?;
    if deleted.rows_affected() == 0 { Err(ApiError::not_found()) } else { Ok(images) }
}

#[derive(Serialize, FromRow)]
pub struct NoteView {
    date: String,
    body: String,
}

pub async fn notes_between(conn: &mut Conn, scope: Scope, from: &str, to: &str) -> Res<Vec<NoteView>> {
    Ok(sqlx::query_as(
        "select date::text as date, body from trading_notes
         where user_id = $1 and date between $2::date and $3::date order by trading_notes.date",
    )
    .bind(scope.user_id)
    .bind(from)
    .bind(to)
    .fetch_all(conn)
    .await?)
}

/// Saves a day's note as typed, or deletes it when the body is empty.
pub async fn save_note(conn: &mut Conn, scope: Scope, date: &str, body: &str) -> Res<()> {
    let query = if body.is_empty() {
        sqlx::query("delete from trading_notes where user_id = $1 and date = $2::date").bind(scope.user_id).bind(date)
    } else {
        sqlx::query(
            "insert into trading_notes (user_id, date, body) values ($1, $2::date, $3)
             on conflict (user_id, date) do update set body = excluded.body, updated_at = now()",
        )
        .bind(scope.user_id)
        .bind(date)
        .bind(body)
    };
    query.execute(conn).await?;
    Ok(())
}
