//! Net worth: its value now, its daily snapshots, and its tile on Home.

use serde::Serialize;
use serde_json::Value;
use sqlx::FromRow;

use super::accounts::{AccountView, account_views};
use super::fx::load_rate_book;
use super::fx::ratebook::RateBook;
use crate::db::Conn;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::modules::TileContext;
use crate::modules::crypto::public::crypto_usd_minor;
use crate::scope::Scope;
use crate::shared::dates::{add_days, last_day_of_month, month_of};
use crate::shared::money::Currency;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct NetWorth {
    total_minor: i64,
    banks_minor: i64,
    crypto_minor: i64,
}

/// Active bank and cash accounts plus the crypto value (USD cents), in the display currency at today's rate.
fn net_worth(
    accounts: &[AccountView],
    rates: &RateBook,
    display: Currency,
    today: &str,
    crypto_usd_minor: i64,
) -> Res<NetWorth> {
    let mut banks_minor = 0;
    for account in accounts {
        banks_minor += rates.convert(account.balance_minor, account.currency, display, today)?;
    }
    // No crypto needs no rate, so a board of AZN accounts keeps working before the first rates arrive.
    let crypto_minor =
        if crypto_usd_minor == 0 { 0 } else { rates.convert(crypto_usd_minor, Currency::Usd, display, today)? };
    Ok(NetWorth { total_minor: banks_minor + crypto_minor, banks_minor, crypto_minor })
}

async fn net_worth_now(
    conn: &mut Conn,
    scope: Scope,
    rates: &RateBook,
    display: Currency,
    today: &str,
) -> Res<(NetWorth, i64)> {
    let accounts = account_views(conn, scope, false).await?;
    let crypto = crypto_usd_minor(conn, scope).await?;
    Ok((net_worth(&accounts, rates, display, today, crypto)?, crypto))
}

/// Stores today's net worth in USD: non-archived bank and cash accounts plus the wallets' crypto. A second call the
/// same day overwrites.
pub async fn take_snapshot(conn: &mut Conn, scope: Scope, rates: &RateBook, today: &str) -> Res<()> {
    let (worth, crypto) = net_worth_now(conn, scope, rates, Currency::Usd, today).await?;
    sqlx::query(
        "insert into networth_snapshots (user_id, date, total_usd_minor, banks_usd_minor, crypto_usd_minor)
         values ($1, $2::date, $3, $4, $5)
         on conflict (user_id, date) do update set total_usd_minor = excluded.total_usd_minor,
           banks_usd_minor = excluded.banks_usd_minor, crypto_usd_minor = excluded.crypto_usd_minor",
    )
    .bind(scope.user_id)
    .bind(today)
    .bind(worth.total_minor)
    .bind(worth.banks_minor)
    .bind(crypto)
    .execute(conn)
    .await?;
    Ok(())
}

pub async fn has_snapshot(conn: &mut Conn, scope: Scope, date: &str) -> Res<bool> {
    Ok(sqlx::query_scalar("select exists (select 1 from networth_snapshots where user_id = $1 and date = $2::date)")
        .bind(scope.user_id)
        .bind(date)
        .fetch_one(conn)
        .await?)
}

#[derive(Debug, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct NetworthPoint {
    date: String,
    total_minor: i64,
}

/// The stored snapshots from `from` to `to` (inclusive), oldest first. Only days that have a snapshot appear. Each
/// point is valued in `currency` at the rate of its own date.
async fn snapshots(
    conn: &mut Conn,
    scope: Scope,
    rates: &RateBook,
    currency: Currency,
    from: &str,
    to: &str,
) -> Res<Vec<NetworthPoint>> {
    let rows: Vec<NetworthPoint> = sqlx::query_as(
        "select date::text, total_usd_minor as total_minor from networth_snapshots
         where user_id = $1 and date between $2::date and $3::date order by networth_snapshots.date",
    )
    .bind(scope.user_id)
    .bind(from)
    .bind(to)
    .fetch_all(conn)
    .await?;
    rows.into_iter()
        .map(|point| {
            let total_minor = rates.convert(point.total_minor, Currency::Usd, currency, &point.date)?;
            Ok(NetworthPoint { total_minor, ..point })
        })
        .collect()
}

/// The snapshots of the `days` days ending `today`.
pub async fn networth_history(
    conn: &mut Conn,
    scope: Scope,
    rates: &RateBook,
    today: &str,
    currency: Currency,
    days: i64,
) -> Res<Vec<NetworthPoint>> {
    snapshots(conn, scope, rates, currency, &add_days(today, 1 - days), today).await
}

/// How many days the tile's line reaches back, today included.
const LINE_DAYS: i64 = 30;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NetWorthTile {
    #[serde(flatten)]
    worth: NetWorth,
    /// The live total minus the latest snapshot of last month, valued at its own date; null without a snapshot.
    change_month_minor: Option<i64>,
    /// The change as a fraction of that snapshot (0.031 is 3.1 %); null without a snapshot or when it was 0 or less.
    change_month_pct: Option<f64>,
    /// The last 30 days, oldest first, ending with today's live total.
    line: Vec<NetworthPoint>,
}

pub async fn load_tile(deps: Deps, ctx: TileContext) -> Res<Value> {
    let TileContext { today, currency, scope, .. } = ctx;
    let mut conn = deps.db.acquire().await?;
    let rates = load_rate_book(&mut conn).await?;
    let (worth, _) = net_worth_now(&mut conn, scope, &rates, currency, &today).await?;

    // The latest snapshot of the previous month (the last day's 23:55 run may have been missed), valued in the
    // display currency at its own date.
    let last_month = month_of(&add_days(&format!("{}-01", month_of(&today)), -1)).to_string();
    let last_day = last_day_of_month(&last_month);
    let (from, to) = (format!("{last_month}-01"), format!("{last_month}-{last_day:02}"));
    let before = snapshots(&mut conn, scope, &rates, currency, &from, &to).await?.pop().map(|point| point.total_minor);
    let change_month_minor = before.map(|before| worth.total_minor - before);
    let change_month_pct = before
        .filter(|before| *before > 0)
        .zip(change_month_minor)
        .map(|(before, change)| change as f64 / before as f64);

    // Today's stored snapshot (if the nightly job ran already) gives way to the live total.
    let mut line = networth_history(&mut conn, scope, &rates, &today, currency, LINE_DAYS).await?;
    line.retain(|point| point.date != today);
    line.push(NetworthPoint { date: today, total_minor: worth.total_minor });
    serde_json::to_value(NetWorthTile { worth, change_month_minor, change_month_pct, line }).map_err(ApiError::other)
}

#[cfg(test)]
mod tests {
    use uuid::Uuid;

    use super::Currency::{Azn, Usd};
    use super::*;
    use crate::modules::money::fx::ratebook::RateRow;

    #[test]
    fn banks_and_crypto_in_the_display_currency() {
        let on = "2026-12-08";
        let rates = RateBook::new(vec![RateRow { date: "2026-12-01".into(), code: "USD".into(), azn_per_unit: 1.7 }]);
        let none = RateBook::new(vec![]);
        let account = |currency, balance_minor| AccountView {
            id: Uuid::nil(),
            name: String::new(),
            kind: "bank".into(),
            currency,
            balance_minor,
            archived: false,
            display_minor: None,
        };
        let accounts = [account(Azn, 17000), account(Usd, 3000), account(Azn, 1700), account(Azn, -1700)];
        for (accounts, rates, display, crypto, banks_minor, crypto_minor) in [
            (&accounts[..], &rates, Usd, 10000, 13000, 10000),
            (&accounts, &rates, Azn, 10000, 22100, 17000),
            (&accounts[..1], &none, Azn, 0, 17000, 0),
            (&[], &none, Usd, 100, 0, 100),
        ] {
            let expected = NetWorth { total_minor: banks_minor + crypto_minor, banks_minor, crypto_minor };
            assert_eq!(net_worth(accounts, rates, display, on, crypto).unwrap(), expected);
        }
        assert_eq!(net_worth(&accounts, &none, Azn, on, 0).unwrap_err().code(), Some("rates_missing"));
        assert_eq!(net_worth(&[], &none, Azn, on, 100).unwrap_err().code(), Some("rates_missing"));
    }
}
