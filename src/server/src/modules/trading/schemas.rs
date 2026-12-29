//! What the trading requests may hold (the zod schemas in src/shared/src/modules/trading).

use std::sync::LazyLock;

use serde::Deserialize;
use serde_json::Value;
use uuid::Uuid;

use super::images::MAX_TRADE_IMAGES;
use crate::schema::{
    Schema, array, boolean, display_currency, has_nonzero_digit, iso_date, nullable, number, object, one_of, string,
    uuid,
};
use crate::shared::money::Currency;
use crate::shared::notes::NOTE_MAX_LENGTH;
use crate::shared::periods::PeriodKind;

const AMOUNT_MESSAGE: &str = "Use an amount up to 999,999,999.99, with up to 2 decimals.";
const PERCENT_MESSAGE: &str = "Use a percent above 0 and up to 100, with up to 2 decimals.";
const TRADE_NOTE_MAX: i64 = 500;
const MAX_LEVERAGE: i64 = 1000;
const CALCULATOR_FIELD_MAX: i64 = 40;
/// What a contract's name ends with after its coin.
const QUOTES: [&str; 4] = ["PERP", "USDT", "USDC", "USD"];

/// The coin a futures contract is on: 'btcusdt', 'BTC/USDT:USDT', 'BTC-PERP' and 'BTCUSDT.P' are all 'BTC'.
fn base_coin(contract: &str) -> String {
    let upper = contract.trim().to_uppercase();
    let mut coin = upper.strip_suffix(".P").unwrap_or(&upper).to_string();
    coin.retain(|c| c.is_ascii_uppercase() || c.is_ascii_digit());
    while let Some(quote) = QUOTES.iter().find(|end| coin.ends_with(**end) && coin.len() > end.len()) {
        coin.truncate(coin.len() - quote.len());
    }
    coin
}

/// USD: up to 9 whole digits, so no sum of them leaves the safe integers.
fn signed_amount() -> Schema {
    string().regex(r"^-?\d{1,9}(\.\d{1,2})?$", AMOUNT_MESSAGE)
}

fn amount() -> Schema {
    string().regex(r"^\d{1,9}(\.\d{1,2})?$", AMOUNT_MESSAGE)
}

fn positive_amount() -> Schema {
    amount().refine(has_nonzero_digit, "Must be more than zero.")
}

/// Above 0 and up to 100, with up to 2 decimals.
fn percent() -> Schema {
    string()
        .regex(r"^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$", PERCENT_MESSAGE)
        .refine(has_nonzero_digit, PERCENT_MESSAGE)
}

fn coin() -> Schema {
    string().cleaned(base_coin).regex(r"^[A-Z0-9]{1,20}$", "Enter a coin, like BTC.")
}

fn side() -> Schema {
    one_of(&["long", "short"])
}

fn leverage() -> Schema {
    number().int().min(1).max(MAX_LEVERAGE)
}

fn trade_note() -> Schema {
    string().trim().max(TRADE_NOTE_MAX)
}

/// All the images of the result, each sent before.
fn image_ids() -> Schema {
    array(uuid()).max(MAX_TRADE_IMAGES)
}

/// One result in USD: a trade (`symbol` and `side`), or a whole day's (neither). `pnl` is the result before `fee`.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TradeCreate {
    pub id: Option<Uuid>,
    pub date: String,
    pub symbol: Option<String>,
    pub side: Option<String>,
    pub pnl: String,
    pub fee: Option<String>,
    pub margin: Option<String>,
    pub leverage: Option<i32>,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub image_ids: Vec<Uuid>,
}

pub static TRADE_CREATE: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("id", uuid().optional()),
        ("date", iso_date()),
        ("symbol", coin().nullable().optional()),
        ("side", side().nullable().optional()),
        ("pnl", signed_amount()),
        ("fee", amount().optional()),
        ("margin", positive_amount().nullable().optional()),
        ("leverage", leverage().nullable().optional()),
        ("note", trade_note().optional()),
        ("imageIds", image_ids().optional()),
    ])
    .strict()
    .rule(|trade, found| {
        let given = |field: &str| trade.get(field).is_some_and(|value| !value.is_null());
        if given("symbol") && !given("side") {
            found.issue("side", "Pick long or short.");
        }
    })
});

/// A null `symbol` makes it a whole day's result, which also drops the side, margin and leverage.
#[derive(Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TradePatch {
    pub date: Option<String>,
    #[serde(default, deserialize_with = "nullable")]
    pub symbol: Option<Option<String>>,
    #[serde(default, deserialize_with = "nullable")]
    pub side: Option<Option<String>>,
    pub pnl: Option<String>,
    pub fee: Option<String>,
    #[serde(default, deserialize_with = "nullable")]
    pub margin: Option<Option<String>>,
    #[serde(default, deserialize_with = "nullable")]
    pub leverage: Option<Option<i32>>,
    pub note: Option<String>,
    pub image_ids: Option<Vec<Uuid>>,
}

pub static TRADE_PATCH: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("date", iso_date()),
        ("symbol", coin().nullable()),
        ("side", side().nullable()),
        ("pnl", signed_amount()),
        ("fee", amount()),
        ("margin", positive_amount().nullable()),
        ("leverage", leverage().nullable()),
        ("note", trade_note()),
        ("imageIds", image_ids()),
    ])
    .strict()
    .partial()
});

/// The whole plan at once; null clears a number. With a percent for the daily loss limit, its amount is ignored.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanBody {
    pub capital: Option<String>,
    pub month_target: Option<String>,
    pub day_loss_limit: Option<String>,
    pub day_risk_percent: Option<String>,
}

pub static PLAN_BODY: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("capital", positive_amount().nullable()),
        ("monthTarget", positive_amount().nullable()),
        ("dayLossLimit", positive_amount().nullable()),
        ("dayRiskPercent", percent().nullable()),
    ])
    .strict()
});

/// What the exchange shows now, in USD; it may be zero.
#[derive(Deserialize)]
pub struct BalanceBody {
    pub balance: String,
}

pub static BALANCE_BODY: LazyLock<Schema> = LazyLock::new(|| object([("balance", amount())]).strict());

#[derive(Deserialize)]
pub struct TradingNote {
    pub body: String,
}

pub static TRADING_NOTE: LazyLock<Schema> =
    LazyLock::new(|| object([("body", string().max(NOTE_MAX_LENGTH))]).strict());

/// What the calculator was given and its costs, kept whole: only the page reads them.
#[derive(Deserialize)]
pub struct SetupCreate {
    pub id: Option<Uuid>,
    pub inputs: Value,
    pub costs: Value,
}

/// A calculator field as it was typed: '2.01', or a small sum like '1500 / 50'.
fn typed() -> Schema {
    string().max(CALCULATOR_FIELD_MAX)
}

pub static SETUP_CREATE: LazyLock<Schema> = LazyLock::new(|| {
    let order = || one_of(&["market", "limit"]);
    object([
        ("id", uuid().optional()),
        (
            "inputs",
            object([
                ("side", side()),
                ("riskMode", one_of(&["usdt", "pct"])),
                ("risk", typed()),
                ("slMode", one_of(&["pct", "price"])),
                ("sl", typed()),
                ("tpMode", one_of(&["r", "pct", "price"])),
                ("tp", typed()),
                ("symbol", typed()),
                ("entry", typed()),
                ("leverage", typed()),
            ])
            .strict(),
        ),
        (
            "costs",
            object([
                ("balance", typed()),
                ("makerFee", typed()),
                ("takerFee", typed()),
                ("entryOrder", order()),
                ("tpOrder", order()),
                ("bnbDiscount", boolean()),
                ("fitFees", boolean()),
                ("mmr", typed()),
            ])
            .strict(),
        ),
    ])
    .strict()
});

#[derive(Deserialize)]
pub struct MonthQuery {
    pub currency: Currency,
}

pub static MONTH_QUERY: LazyLock<Schema> = LazyLock::new(|| object([("currency", display_currency())]));

#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StatsKind {
    Month,
    Year,
    All,
}

#[derive(Deserialize)]
pub struct StatsQuery {
    pub kind: StatsKind,
    pub period: Option<String>,
    pub currency: Currency,
}

pub static STATS_QUERY: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("kind", one_of(&["month", "year", "all"])),
        ("period", string().optional()),
        ("currency", display_currency()),
    ])
});

/// Which review: a day, a week, a month or a year, by its key.
#[derive(Deserialize)]
pub struct ReviewQuery {
    pub kind: PeriodKind,
    pub period: String,
    pub currency: Currency,
}

pub static REVIEW_QUERY: LazyLock<Schema> = LazyLock::new(|| {
    object([
        ("kind", one_of(&["day", "week", "month", "year"])),
        ("period", string()),
        ("currency", display_currency()),
    ])
});

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_contract_is_its_coin() {
        for contract in ["btcusdt", "BTC/USDT:USDT", "BTC-PERP", "BTCUSDT.P", " btc ", "BTC_USDC", "BTCUSD"] {
            assert_eq!(base_coin(contract), "BTC", "{contract}");
        }
        assert_eq!((base_coin("1000pepeusdt"), base_coin("USDC")), ("1000PEPE".into(), "USDC".into()));
    }

    #[test]
    fn a_trade_needs_a_side_and_a_whole_day_does_not() {
        let takes = |body| TRADE_CREATE.accepts(&body);
        assert!(takes(json!({ "date": "2026-12-08", "pnl": "-12.5" })));
        assert!(takes(json!({ "date": "2026-12-08", "pnl": "0", "fee": "1.20", "symbol": "eth", "side": "short" })));
        assert!(!takes(json!({ "date": "2026-12-08", "pnl": "1", "symbol": "eth" })));
        assert!(!takes(json!({ "date": "2026-12-08", "pnl": "1", "symbol": "  ", "side": "long" })));
        assert!(!takes(json!({ "date": "2026-12-08", "pnl": "1234567890" })));
        assert!(!takes(json!({ "date": "2026-12-08", "pnl": "1", "fee": "-1" })));
    }
}
