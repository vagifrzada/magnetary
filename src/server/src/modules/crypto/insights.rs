//! One wallet over time: each token's result, its worth day by day, its money in and out by month and its latest
//! transfers.

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Utc};
use num_bigint::BigInt;
use serde::Serialize;
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

use super::chain::{Chain, TokenMode};
use super::prices::{PriceAt, PriceClient, price_id};
use super::service::Display;
use super::types::Direction;
use super::units::{raw_to_decimal, usd_minor_of};
use crate::clock::iso;
use crate::collate::compare;
use crate::db::Conn;
use crate::errors::{ApiError, Res};
use crate::scope::Scope;
use crate::shared::dates::{add_days, days_between, month_of, months_back};

const ACTIVITY_LIMIT: usize = 100;
const MONTHS: u32 = 12;
/// The most points the worth line has; a longer history is sampled every few days.
const MAX_POINTS: i64 = 90;
const EPOCH: &str = "1970-01-01";

/// One token's result in a wallet, from its priced transfers; money in the display currency at today's rate.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TokenResultView {
    chain: Chain,
    token: String,
    symbol: String,
    /// What the wallet holds now, '0' once it has all gone.
    amount: String,
    /// The average USD price it came in at, over the priced transfers in; None when none was priced.
    avg_in_usd: Option<f64>,
    in_minor: i64,
    out_minor: i64,
    /// What it is worth now; 0 once it has all gone.
    value_minor: i64,
    /// `value_minor` less what came in plus what went out.
    gain_minor: i64,
    /// A fraction of `in_minor`, or None when nothing priced came in.
    gain_pct: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    logo: Option<String>,
}

/// The wallet at the end of a day: what it was worth then and what had been put in, less what was taken out, by then.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WorthPointView {
    day: String,
    worth_minor: i64,
    net_in_minor: i64,
}

/// What came into and went out of the wallet in a month, at each transfer's price then.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MonthFlowView {
    month: String,
    in_minor: i64,
    out_minor: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ActivityView {
    chain: Chain,
    tx_id: String,
    at: String,
    direction: Direction,
    symbol: String,
    amount: String,
    /// What it was worth when it moved; None when no price was found.
    then_minor: Option<i64>,
    /// The same amount at today's price; None when the wallet has no price for the token now.
    now_minor: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WalletInsightsView {
    tokens: Vec<TokenResultView>,
    /// Oldest first, ending today with the wallet's value; empty before the first transfer.
    worth: Vec<WorthPointView>,
    /// True when some day had no market price for a token and used the price at its nearest transfer instead.
    worth_estimated: bool,
    /// The last twelve months, oldest first, this month last.
    months: Vec<MonthFlowView>,
    /// The latest transfers, newest first.
    activity: Vec<ActivityView>,
    /// How many transfers there are in all.
    transfers: usize,
}

#[derive(Clone, Debug, FromRow)]
struct Transfer {
    chain: Chain,
    tx_id: String,
    seq: String,
    token: String,
    symbol: String,
    decimals: i32,
    direction: Direction,
    amount_raw: String,
    at: DateTime<Utc>,
    usd_minor: Option<i64>,
    mode: TokenMode,
    /// The date of `at` in the user's zone.
    #[sqlx(skip)]
    day: String,
}

impl Transfer {
    /// The raw amount, negative when it left.
    fn change(&self) -> BigInt {
        let amount: BigInt = self.amount_raw.parse().unwrap_or_default();
        if self.direction == Direction::In { amount } else { -amount }
    }

    /// The USD price a priced transfer moved at.
    fn implied_price(&self) -> Option<f64> {
        let amount: f64 = raw_to_decimal(&self.amount_raw, self.decimals).parse().ok()?;
        (amount > 0.0).then_some(self.usd_minor? as f64 / 100.0 / amount)
    }
}

#[derive(FromRow)]
struct Held {
    chain: Chain,
    token: String,
    symbol: String,
    decimals: i32,
    logo: Option<String>,
    amount_raw: String,
    price_usd: Option<f64>,
    value_usd_minor: Option<i64>,
    mode: TokenMode,
}

struct Token {
    chain: Chain,
    token: String,
    symbol: String,
    decimals: i32,
    logo: Option<String>,
    /// What the wallet holds now, raw; 0 for a token it no longer has a row for.
    held_raw: String,
    price_usd: Option<f64>,
    mode: TokenMode,
    /// What it counts for in the wallet's value now, as the wallet page counts it; None when it does not count.
    value: Option<i64>,
    /// Has a row in the wallet's tokens, so it is still held.
    held: bool,
    /// Oldest first.
    transfers: Vec<Transfer>,
}

impl Token {
    /// USD cents that came in and went out, over the priced transfers.
    fn flows(&self) -> (i64, i64) {
        flows(self.transfers.iter())
    }

    /// The raw amount held at the end of each day, walked back from what is held now.
    fn held_on(&self, days: &[String]) -> Vec<BigInt> {
        let total: BigInt = self.transfers.iter().map(Transfer::change).sum();
        let now: BigInt = self.held_raw.parse().unwrap_or_default();
        let mut later = self.transfers.iter().peekable();
        let mut held = now - total;
        days.iter()
            .map(|day| {
                while let Some(transfer) = later.next_if(|transfer| transfer.day <= *day) {
                    held += transfer.change();
                }
                held.clone().max(BigInt::ZERO)
            })
            .collect()
    }

    /// The price at the latest priced transfer on or before `day`, or else at the earliest one after it.
    fn nearest_transfer_price(&self, day: &str) -> Option<f64> {
        let split = self.transfers.partition_point(|transfer| transfer.day.as_str() <= day);
        let (before, after) = self.transfers.split_at(split);
        before.iter().rev().chain(after).find_map(Transfer::implied_price)
    }
}

fn flows<'a>(transfers: impl Iterator<Item = &'a Transfer>) -> (i64, i64) {
    transfers.fold((0, 0), |(came_in, went_out), transfer| {
        let usd = transfer.usd_minor.unwrap_or(0);
        if transfer.direction == Direction::In { (came_in + usd, went_out) } else { (came_in, went_out + usd) }
    })
}

/// Days from the first transfer to today, at most `MAX_POINTS` + 2 of them, on a grid fixed to the calendar so cached
/// prices stay useful.
fn worth_days(first: &str, today: &str) -> Vec<String> {
    if first >= today {
        return vec![today.to_string()];
    }
    let (start, end) = (days_between(EPOCH, first), days_between(EPOCH, today));
    let step = ((end - start + MAX_POINTS - 1) / MAX_POINTS).max(1);
    // The multiples of `step` strictly between the two.
    let grid = (start.div_euclid(step) + 1..).map(|n| n * step).take_while(|n| *n < end);
    let grid = grid.map(|n| add_days(EPOCH, n));
    std::iter::once(first.to_string()).chain(grid).chain([today.to_string()]).collect()
}

/// Every token the wallet holds or once moved, but those hidden by hand.
async fn load_tokens(conn: &mut Conn, scope: Scope, id: Uuid) -> Res<Vec<Token>> {
    let held: Vec<Held> = sqlx::query_as(
        "select t.chain, t.token, t.symbol, t.decimals, t.logo, t.amount_raw::text, t.price_usd, t.value_usd_minor,
           coalesce(m.mode, 'auto') as mode
         from wallet_tokens t
         left join token_modes m on m.user_id = t.user_id and m.chain = t.chain and m.token = t.token
         where t.wallet_id = $1 and t.user_id = $2",
    )
    .bind(id)
    .bind(scope.user_id)
    .fetch_all(&mut *conn)
    .await?;
    let transfers: Vec<Transfer> = sqlx::query_as(
        "select t.chain, t.tx_id, t.seq, t.token, t.symbol, t.decimals, t.direction, t.amount_raw::text, t.at,
           t.usd_minor, coalesce(m.mode, 'auto') as mode
         from wallet_transfers t
         left join token_modes m on m.user_id = t.user_id and m.chain = t.chain and m.token = t.token
         where t.wallet_id = $1 and t.user_id = $2 order by t.at, t.seq",
    )
    .bind(id)
    .bind(scope.user_id)
    .fetch_all(conn)
    .await?;

    let mut tokens: Vec<Token> = vec![];
    let mut place: HashMap<(Chain, String), usize> = HashMap::new();
    for row in held {
        place.insert((row.chain, row.token.clone()), tokens.len());
        let counted = row.mode.shows(row.value_usd_minor.is_some());
        tokens.push(Token {
            chain: row.chain,
            token: row.token,
            symbol: row.symbol,
            decimals: row.decimals,
            logo: row.logo.filter(|logo| !logo.is_empty()),
            held_raw: row.amount_raw,
            price_usd: row.price_usd,
            mode: row.mode,
            value: counted.then_some(row.value_usd_minor.unwrap_or(0)),
            held: true,
            transfers: vec![],
        });
    }
    for mut row in transfers {
        row.day = scope.clock.day_of(row.at);
        let place = *place.entry((row.chain, row.token.clone())).or_insert_with(|| {
            tokens.push(Token {
                chain: row.chain,
                token: row.token.clone(),
                symbol: String::new(),
                decimals: row.decimals,
                logo: None,
                held_raw: "0".to_string(),
                price_usd: None,
                mode: row.mode,
                value: None,
                held: false,
                transfers: vec![],
            });
            tokens.len() - 1
        });
        let token = &mut tokens[place];
        // A token that has gone takes the symbol of its latest transfer.
        if !token.held {
            token.symbol.clone_from(&row.symbol);
        }
        token.transfers.push(row);
    }
    tokens.retain(|token| token.mode != TokenMode::Hidden);
    Ok(tokens)
}

/// A price id and a day, and its price, None when there is none.
type DayPrices = HashMap<(String, String), Option<f64>>;

/// Prices for what `wanted` asks; looked up from DefiLlama once and kept, a failed lookup is not kept.
async fn day_prices(db: &PgPool, prices: &PriceClient, wanted: Vec<(String, String)>) -> Res<DayPrices> {
    if wanted.is_empty() {
        return Ok(DayPrices::new());
    }
    let ids: HashSet<&str> = wanted.iter().map(|(id, _)| id.as_str()).collect();
    let days: HashSet<&str> = wanted.iter().map(|(_, day)| day.as_str()).collect();
    let stored: Vec<(String, String, Option<f64>)> = sqlx::query_as(
        "select price_id, day::text, price_usd from crypto_day_prices
         where price_id = any($1) and day = any($2::text[]::date[])",
    )
    .bind(ids.into_iter().collect::<Vec<_>>())
    .bind(days.into_iter().collect::<Vec<_>>())
    .fetch_all(db)
    .await?;
    let mut found: DayPrices = stored.into_iter().map(|(id, day, price)| ((id, day), price)).collect();

    // Noon UTC is on the same calendar day in Baku and everywhere near it.
    let noon = |(id, day): &(String, String)| -> Option<PriceAt> {
        Some((id.clone(), format!("{day}T12:00:00Z").parse().ok()?))
    };
    let missing: Vec<(String, String)> = wanted.into_iter().filter(|want| !found.contains_key(want)).collect();
    if missing.is_empty() {
        return Ok(found);
    }
    let asked: Vec<PriceAt> = missing.iter().filter_map(noon).collect();
    let Ok(answer) = prices.historical(&asked).await else { return Ok(found) };
    let looked_up: Vec<_> =
        missing.into_iter().map(|want| (noon(&want).and_then(|at| answer.get(&at).copied()), want)).collect();
    sqlx::query(
        "insert into crypto_day_prices (price_id, day, price_usd)
         select id, day::date, price from unnest($1::text[], $2::text[], $3::float8[]) as asked(id, day, price)
         on conflict do nothing",
    )
    .bind(looked_up.iter().map(|(_, (id, _))| id.as_str()).collect::<Vec<_>>())
    .bind(looked_up.iter().map(|(_, (_, day))| day.as_str()).collect::<Vec<_>>())
    .bind(looked_up.iter().map(|(price, _)| *price).collect::<Vec<_>>())
    .execute(db)
    .await?;
    found.extend(looked_up.into_iter().map(|(price, want)| (want, price)));
    Ok(found)
}

/// Each token's result: the largest value first, then the largest gain or loss.
fn token_results(tokens: &[Token], display: &Display) -> Res<Vec<TokenResultView>> {
    let mut results: Vec<(i64, TokenResultView)> = vec![];
    for token in tokens {
        let (came_in, went_out) = token.flows();
        if token.value.is_none() && came_in == 0 && went_out == 0 {
            continue;
        }
        let priced_in = token.transfers.iter().filter(|t| t.direction == Direction::In && t.usd_minor.is_some());
        let priced_in: BigInt = priced_in.map(Transfer::change).sum();
        let priced_in: f64 = raw_to_decimal(&priced_in.to_string(), token.decimals).parse().unwrap_or(0.0);
        let value = token.value.unwrap_or(0);
        let gain = value - (came_in - went_out);
        results.push((
            value,
            TokenResultView {
                chain: token.chain,
                token: token.token.clone(),
                symbol: token.symbol.clone(),
                amount: raw_to_decimal(&token.held_raw, token.decimals),
                avg_in_usd: (priced_in > 0.0).then(|| came_in as f64 / 100.0 / priced_in),
                in_minor: display.money(came_in)?,
                out_minor: display.money(went_out)?,
                value_minor: display.money(value)?,
                gain_minor: display.money(gain)?,
                gain_pct: (came_in > 0).then(|| gain as f64 / came_in as f64),
                logo: token.logo.clone(),
            },
        ));
    }
    results.sort_by(|(a_value, a), (b_value, b)| {
        (b_value.cmp(a_value))
            .then_with(|| b.gain_minor.abs().cmp(&a.gain_minor.abs()))
            .then_with(|| compare(&a.symbol, &b.symbol))
    });
    Ok(results.into_iter().map(|(_, view)| view).collect())
}

fn month_flows(tokens: &[Token], display: &Display) -> Res<Vec<MonthFlowView>> {
    let transfers = || tokens.iter().flat_map(|token| &token.transfers);
    let flow = |month: String| {
        let (came_in, went_out) = flows(transfers().filter(|transfer| month_of(&transfer.day) == month));
        Ok(MonthFlowView { month, in_minor: display.money(came_in)?, out_minor: display.money(went_out)? })
    };
    months_back(month_of(&display.today), MONTHS).into_iter().map(flow).collect()
}

/// The latest transfers and how many there are; one that has no price, of a token nobody asked to see, is not listed.
fn activity(tokens: &[Token], display: &Display) -> Res<(Vec<ActivityView>, usize)> {
    let mut listed: Vec<(&Token, &Transfer)> = vec![];
    for token in tokens {
        let shown = token.price_usd.is_some() || token.mode == TokenMode::Shown;
        listed.extend(token.transfers.iter().filter(|t| shown || t.usd_minor.is_some()).map(|t| (token, t)));
    }
    listed.sort_by(|(_, a), (_, b)| {
        b.at.cmp(&a.at).then_with(|| compare(&b.tx_id, &a.tx_id)).then_with(|| compare(&b.seq, &a.seq))
    });
    let view = |(token, transfer): &(&Token, &Transfer)| {
        let now = token.price_usd.and_then(|price| usd_minor_of(&transfer.amount_raw, transfer.decimals, price));
        Ok(ActivityView {
            chain: transfer.chain,
            tx_id: transfer.tx_id.clone(),
            at: iso(transfer.at),
            direction: transfer.direction,
            symbol: token.symbol.clone(),
            amount: raw_to_decimal(&transfer.amount_raw, transfer.decimals),
            then_minor: transfer.usd_minor.map(|usd| display.money(usd)).transpose()?,
            now_minor: now.map(|usd| display.money(usd)).transpose()?,
        })
    };
    let latest = listed.iter().take(ACTIVITY_LIMIT).map(view).collect::<Res<_>>()?;
    Ok((latest, listed.len()))
}

/// What one token was held at on each past day.
struct Tracked<'a> {
    token: &'a Token,
    price_id: String,
    held_on: Vec<BigInt>,
}

/// The tokens worth following back through `past`. One still held but not counted now (unpriced, not shown by hand) is
/// not counted on the days before either.
fn track<'a>(tokens: &'a [Token], past: &[String]) -> Vec<Tracked<'a>> {
    let priced = |token: &&Token| token.price_usd.is_some() || token.transfers.iter().any(|t| t.usd_minor.is_some());
    let followed = tokens.iter().filter(|token| token.value.is_some() || !token.held).filter(priced);
    followed
        .map(|token| Tracked { token, price_id: price_id(token.chain, &token.token), held_on: token.held_on(past) })
        .collect()
}

/// Worth day by day: what was held at the end of each day at that day's price, then today's value. The flag is whether
/// some day had no market price.
fn worth_line(
    tokens: &[Token],
    past: &[String],
    tracked: &[Tracked],
    prices: &DayPrices,
    display: &Display,
) -> Res<(Vec<WorthPointView>, bool)> {
    let transfers = || tokens.iter().flat_map(|token| &token.transfers);
    let net_in = |(came_in, went_out): (i64, i64)| came_in - went_out;
    let mut estimated = false;
    let mut line = vec![];
    for (i, day) in past.iter().enumerate() {
        let mut worth = 0;
        for Tracked { token, price_id, held_on } in tracked {
            if held_on[i] == BigInt::ZERO {
                continue;
            }
            let market = prices.get(&(price_id.clone(), day.clone())).copied().flatten();
            estimated |= market.is_none();
            if let Some(price) = market.or_else(|| token.nearest_transfer_price(day)).or(token.price_usd) {
                worth += usd_minor_of(&held_on[i].to_string(), token.decimals, price).unwrap_or(0);
            }
        }
        let by_then = net_in(flows(transfers().filter(|transfer| transfer.day <= *day)));
        line.push(WorthPointView {
            day: day.clone(),
            worth_minor: display.money(worth)?,
            net_in_minor: display.money(by_then)?,
        });
    }
    let value = tokens.iter().filter_map(|token| token.value).sum();
    line.push(WorthPointView {
        day: display.today.clone(),
        worth_minor: display.money(value)?,
        net_in_minor: display.money(net_in(flows(transfers())))?,
    });
    Ok((line, estimated))
}

/// Money is in the display currency at today's rate, as on the rest of the wallet page, so the figures add up to the
/// ones above them. A token hidden by hand is left out everywhere. A missing wallet is a 404.
pub async fn wallet_insights(
    db: &PgPool,
    scope: Scope,
    prices: &PriceClient,
    id: Uuid,
    display: &Display,
) -> Res<WalletInsightsView> {
    let mut conn = db.acquire().await?;
    sqlx::query("select 1 from wallets where account_id = $1 and user_id = $2")
        .bind(id)
        .bind(scope.user_id)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or_else(ApiError::not_found)?;
    let tokens = load_tokens(&mut conn, scope, id).await?;
    // The price lookup may take a while.
    drop(conn);

    let first_day = tokens.iter().flat_map(|token| &token.transfers).map(|transfer| &transfer.day).min();
    let (worth, worth_estimated) = match first_day {
        None => (vec![], false),
        Some(first) => {
            let mut past = worth_days(first, &display.today);
            past.pop();
            let tracked = track(&tokens, &past);
            let mut wanted = vec![];
            for Tracked { price_id, held_on, .. } in &tracked {
                let held = past.iter().zip(held_on).filter(|(_, held)| **held > BigInt::ZERO);
                wanted.extend(held.map(|(day, _)| (price_id.clone(), day.clone())));
            }
            let found = day_prices(db, prices, wanted).await?;
            worth_line(&tokens, &past, &tracked, &found, display)?
        }
    };
    let (activity, transfers) = activity(&tokens, display)?;
    Ok(WalletInsightsView {
        tokens: token_results(&tokens, display)?,
        worth,
        worth_estimated,
        months: month_flows(&tokens, display)?,
        activity,
        transfers,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn transfer(day: &str, direction: Direction, amount_raw: &str, usd_minor: Option<i64>) -> Transfer {
        Transfer {
            chain: Chain::Ethereum,
            tx_id: day.into(),
            seq: "0".into(),
            token: "0xt".into(),
            symbol: "T".into(),
            decimals: 2,
            direction,
            amount_raw: amount_raw.into(),
            at: format!("{day}T12:00:00Z").parse().unwrap(),
            usd_minor,
            mode: TokenMode::Auto,
            day: day.into(),
        }
    }

    fn token(held_raw: &str, transfers: Vec<Transfer>) -> Token {
        Token {
            chain: Chain::Ethereum,
            token: "0xt".into(),
            symbol: "T".into(),
            decimals: 2,
            logo: None,
            held_raw: held_raw.into(),
            price_usd: None,
            mode: TokenMode::Auto,
            value: None,
            held: true,
            transfers,
        }
    }

    #[test]
    fn worth_days_stay_few_and_on_one_grid() {
        assert_eq!(worth_days("2026-12-08", "2026-12-08"), ["2026-12-08"]);
        assert_eq!(worth_days("2026-12-09", "2026-12-08"), ["2026-12-08"]);
        assert_eq!(worth_days("2026-12-05", "2026-12-08"), ["2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08"]);
        let (long, next) = (worth_days("2024-01-10", "2026-12-08"), worth_days("2024-01-10", "2026-12-09"));
        assert!(long.len() <= MAX_POINTS as usize + 2 && long.len() > 80, "{}", long.len());
        assert!(long.is_sorted_by(|a, b| a < b));
        // A day later the grid between the ends is the same, so its cached prices are used again.
        assert_eq!(long[1..80], next[1..80]);
    }

    #[test]
    fn holdings_are_walked_back_from_today_and_never_below_zero() {
        let moves = vec![
            transfer("2026-12-02", Direction::In, "500", None),
            transfer("2026-12-04", Direction::Out, "200", None),
        ];
        let days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"].map(String::from);
        let on = |held| token(held, moves.clone()).held_on(&days).iter().map(BigInt::to_string).collect::<Vec<_>>();
        // 100 were there before the first transfer.
        assert_eq!(on("400"), ["100", "600", "600", "400"]);
        // More left than came: a token that takes a fee, or a transfer never seen.
        assert_eq!(on("0"), ["0", "200", "200", "0"]);
    }

    #[test]
    fn a_day_without_a_market_price_takes_the_nearest_transfers() {
        let token = token(
            "0",
            vec![
                transfer("2026-12-02", Direction::In, "100", Some(200)),
                transfer("2026-12-04", Direction::In, "100", None),
                transfer("2026-12-06", Direction::Out, "200", Some(1000)),
            ],
        );
        let price = |day| token.nearest_transfer_price(day);
        assert_eq!([price("2026-12-01"), price("2026-12-05"), price("2026-12-06")], [Some(2.0), Some(2.0), Some(5.0)]);
        assert_eq!(token.flows(), (200, 1000));
    }
}
