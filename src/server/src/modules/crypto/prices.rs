//! USD prices from DefiLlama (free, no key).

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Utc};
use serde_json::{Map, Value, json};

use super::chain::{Chain, NATIVE_TOKEN};
use super::http::{Client, encode_component};
use super::types::CryptoError;
use crate::shared::text::utf16_len;

const EVM_NATIVE_ADDRESS: &str = "0x0000000000000000000000000000000000000000";
const WRAPPED_SOL_MINT: &str = "So11111111111111111111111111111111111111112";

/// Most ids in one `/prices/current` call; the free host rejects URLs over 9,000 characters.
const CURRENT_CHUNK: usize = 100;
/// Longest `/batchHistorical` URL it will build, below the free host's 9,000.
const MAX_URL_LENGTH: usize = 8000;
/// How far from the asked moment a historical point may be.
const MAX_POINT_DISTANCE_SECONDS: f64 = 6.0 * 3600.0;
/// A quote below this is not trusted.
const MIN_CONFIDENCE: f64 = 0.9;
const MAX_SYMBOL_LENGTH: usize = 32;

/// The DefiLlama coin id of a token. A chain's own coin is priced as its wrapped or zero-address form.
pub fn price_id(chain: Chain, token: &str) -> String {
    let token = match chain {
        _ if token != NATIVE_TOKEN => token,
        Chain::Solana => WRAPPED_SOL_MINT,
        Chain::Ethereum => EVM_NATIVE_ADDRESS,
    };
    format!("{chain}:{token}")
}

/// The price in a quote that can be trusted: more than zero, and not marked as doubtful.
fn trusted(quote: &Value) -> Option<f64> {
    let doubtful = quote["confidence"].as_f64().is_some_and(|confidence| confidence < MIN_CONFIDENCE);
    quote["price"].as_f64().filter(|price| price.is_finite() && *price > 0.0 && !doubtful)
}

/// A token and the moment its price is wanted for.
pub type PriceAt = (String, DateTime<Utc>);

/// Clones share the limiter.
#[derive(Clone)]
pub struct PriceClient {
    client: Client,
    base: String,
}

impl PriceClient {
    pub fn new(client: Client, base: String) -> PriceClient {
        PriceClient { client, base }
    }

    /// The `coins` of a reply.
    async fn coins(&self, url: &str) -> Result<Map<String, Value>, CryptoError> {
        match self.client.get(url).await? {
            Value::Object(mut reply) => match reply.remove("coins") {
                Some(Value::Object(coins)) => Ok(coins),
                None => Ok(Map::new()),
                Some(_) => Err(CryptoError::provider("DefiLlama sent a reply this app can’t read.")),
            },
            _ => Err(CryptoError::provider("DefiLlama sent a reply this app can’t read.")),
        }
    }

    /// The current quote of each id DefiLlama knows, `CURRENT_CHUNK` ids per call.
    async fn quotes(&self, ids: impl IntoIterator<Item = String>) -> Result<Map<String, Value>, CryptoError> {
        let mut quotes = Map::new();
        for chunk in unique(ids).chunks(CURRENT_CHUNK) {
            quotes.extend(self.coins(&format!("{}/prices/current/{}", self.base, chunk.join(","))).await?);
        }
        Ok(quotes)
    }

    /// USD prices now, keyed by id. An unknown or low-confidence id has no entry.
    pub async fn current(&self, ids: &[String]) -> Result<HashMap<String, f64>, CryptoError> {
        #[cfg(feature = "test-hooks")]
        if let Some(prices) = crate::test_hooks::fake_prices("current", json!(ids)).await {
            return prices.map_err(CryptoError::provider);
        }
        let quotes = self.quotes(ids.iter().cloned()).await?;
        Ok(ids.iter().filter_map(|id| Some((id.clone(), trusted(quotes.get(id)?)?))).collect())
    }

    /// USD prices at each asked moment. A missing, distant or low-confidence point has no entry.
    pub async fn historical(&self, wanted: &[PriceAt]) -> Result<HashMap<PriceAt, f64>, CryptoError> {
        #[cfg(feature = "test-hooks")]
        {
            let ask = wanted.iter().map(|(id, at)| json!({ "id": id, "at": crate::clock::iso(*at) })).collect();
            if let Some(prices) = crate::test_hooks::fake_prices("historical", ask).await {
                let prices = prices.map_err(CryptoError::provider)?;
                let price = |(id, at): &PriceAt| prices.get(&format!("{id}@{}", crate::clock::iso(*at))).copied();
                return Ok(wanted.iter().filter_map(|want| Some((want.clone(), price(want)?))).collect());
            }
        }
        let mut points: HashMap<String, Vec<Value>> = HashMap::new();
        for url in history_urls(&self.base, wanted) {
            for (id, mut series) in self.coins(&url).await? {
                if let Some(Value::Array(found)) = series.get_mut("prices").map(Value::take) {
                    points.entry(id).or_default().extend(found);
                }
            }
        }
        let price = |(id, at): &PriceAt| nearest_price(points.get(id)?, at.timestamp());
        Ok(wanted.iter().filter_map(|want| Some((want.clone(), price(want)?))).collect())
    }

    /// Token symbols for Solana mints, so a Solana wallet needs no second provider for names. Each quote carries the
    /// coin's symbol, in any case, so it is upper-cased. A mint DefiLlama doesn't know is left out.
    pub async fn solana_symbols(&self, mints: &[String]) -> Result<HashMap<String, String>, CryptoError> {
        let quotes = self.quotes(mints.iter().map(|mint| price_id(Chain::Solana, mint))).await?;
        let symbol = |mint: &String| {
            let symbol = quotes.get(&price_id(Chain::Solana, mint))?["symbol"].as_str()?;
            let usable = !symbol.is_empty() && utf16_len(symbol) <= MAX_SYMBOL_LENGTH && !symbol.contains('\0');
            usable.then(|| symbol.to_uppercase())
        };
        Ok(mints.iter().filter_map(|mint| Some((mint.clone(), symbol(mint)?))).collect())
    }
}

/// Each value once, in the order they first came.
pub fn unique(values: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut seen = HashSet::new();
    values.into_iter().filter(|value| seen.insert(value.clone())).collect()
}

/// The `/batchHistorical` calls for what is wanted, each URL at most `MAX_URL_LENGTH` long.
fn history_urls(base: &str, wanted: &[PriceAt]) -> Vec<String> {
    let mut asked = HashSet::new();
    let mut by_id: Vec<(&str, Vec<i64>)> = vec![];
    let mut place: HashMap<&str, usize> = HashMap::new();
    for (id, at) in wanted {
        let stamp = at.timestamp();
        if asked.insert((id, stamp)) {
            let place = *place.entry(id).or_insert_with(|| {
                by_id.push((id, vec![]));
                by_id.len() - 1
            });
            by_id[place].1.push(stamp);
        }
    }

    // The query is `{"<id>":[<stamp>,…],…}`, encoded; a stamp's digits stay as they are.
    let start = format!("{base}/batchHistorical?coins={}", encode_component("{"));
    let end = encode_component("]}");
    let comma = encode_component(",");
    let mut urls = vec![];
    let mut url = start.clone();
    for (id, stamps) in by_id {
        let head = encode_component(&format!("{}:[", json!(id)));
        let mut listed = false;
        for stamp in stamps {
            let more = match (listed, url.len() > start.len()) {
                (true, _) => format!("{comma}{stamp}"),
                (false, true) => format!("{}{comma}{head}{stamp}", encode_component("]")),
                (false, false) => format!("{head}{stamp}"),
            };
            if url.len() > start.len() && url.len() + more.len() + end.len() > MAX_URL_LENGTH {
                urls.push(format!("{url}{end}"));
                url = format!("{start}{head}{stamp}");
            } else {
                url.push_str(&more);
            }
            listed = true;
        }
    }
    if url.len() > start.len() {
        urls.push(format!("{url}{end}"));
    }
    urls
}

/// The price at the point nearest to `wanted` (unix seconds), when that one is near enough and trusted.
fn nearest_price(points: &[Value], wanted: i64) -> Option<f64> {
    let distance = |point: &Value| Some((point["timestamp"].as_f64()? - wanted as f64).abs());
    let (nearest, distance) = points
        .iter()
        .filter_map(|point| Some((point, distance(point)?)))
        .reduce(|best, next| if next.1 < best.1 { next } else { best })?;
    if distance <= MAX_POINT_DISTANCE_SECONDS { trusted(nearest) } else { None }
}

#[cfg(test)]
mod tests {
    use chrono::TimeDelta;
    use percent_encoding::percent_decode_str;

    use super::super::http::fake::{Calls, provider, reply};
    use super::*;
    use crate::shared::text::read_json;

    const ETH: &str = "ethereum:0x0000000000000000000000000000000000000000";
    const SOL: &str = "solana:So11111111111111111111111111111111111111112";
    const USDC: &str = "solana:EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const ETH_USDC: &str = "ethereum:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48";
    const ABSENT: &str = "ethereum:0x000000000000000000000000000000000000dead";
    const CURRENT: &str = include_str!("../../../test/fixtures/crypto/llama-current.json");
    /// Recorded for `day(0)` and `day(1)`.
    const HISTORY: &str = include_str!("../../../test/fixtures/crypto/llama-batch-historical.json");

    fn day(n: i64) -> DateTime<Utc> {
        "2024-12-10T00:00:00Z".parse::<DateTime<Utc>>().unwrap() + TimeDelta::days(n)
    }

    fn client(answer: impl Fn(&str) -> Value + Send + Sync + 'static) -> (PriceClient, Calls) {
        let (fetch, calls) = provider(move |url, _| reply(200, &answer(url).to_string()));
        (PriceClient::new(Client::new(&fetch, 0), "https://llama.test".into()), calls)
    }

    fn urls(calls: &Calls) -> Vec<String> {
        calls.lock().unwrap().iter().map(|(url, _)| url.clone()).collect()
    }

    fn ids(url: &str) -> Vec<String> {
        url.split_once("/prices/current/").unwrap().1.split(',').map(String::from).collect()
    }

    fn coins(url: &str) -> Value {
        let query = url.strip_prefix("https://llama.test/batchHistorical?coins=").unwrap();
        read_json(&percent_decode_str(query).decode_utf8().unwrap()).unwrap()
    }

    #[test]
    fn a_native_coin_is_priced_as_its_wrapped_form() {
        assert_eq!(price_id(Chain::Ethereum, "native"), ETH);
        assert_eq!(price_id(Chain::Solana, "native"), SOL);
        assert_eq!(price_id(Chain::Ethereum, "0xabc"), "ethereum:0xabc");
    }

    #[tokio::test]
    async fn current_prices_are_known_and_trusted() {
        let mut recorded = read_json(CURRENT).unwrap();
        let price = |recorded: &Value, id: &str| recorded["coins"][id]["price"].as_f64().unwrap();
        let known = price(&recorded, ETH);
        recorded["coins"][SOL]["confidence"] = json!(0.5);
        recorded["coins"][USDC]["price"] = json!(0);
        recorded["coins"][ETH_USDC]["confidence"] = json!(0.9);
        let usdc = price(&recorded, ETH_USDC);
        let (client, calls) = client(move |_| recorded.clone());
        let asked = [ETH, SOL, USDC, ETH_USDC, ABSENT, ETH].map(String::from);
        let prices = client.current(&asked).await.unwrap();
        assert_eq!(prices, HashMap::from([(ETH.into(), known), (ETH_USDC.into(), usdc)]));
        assert_eq!(urls(&calls).iter().map(|url| ids(url)).collect::<Vec<_>>(), [asked[..5].to_vec()]);
        assert!(client.current(&[]).await.unwrap().is_empty());
        assert_eq!(urls(&calls).len(), 1);
    }

    #[tokio::test]
    async fn current_prices_are_asked_100_at_a_time() {
        let (client, calls) = client(|url| {
            let quotes: Map<String, Value> = ids(url).into_iter().map(|id| (id, json!({ "price": 2 }))).collect();
            json!({ "coins": quotes })
        });
        let asked: Vec<String> = (0..250).map(|i| price_id(Chain::Ethereum, &format!("0x{i:040x}"))).collect();
        assert_eq!(client.current(&asked).await.unwrap().len(), 250);
        assert_eq!(urls(&calls).iter().map(|url| ids(url).len()).collect::<Vec<_>>(), [100, 100, 50]);
        assert!(urls(&calls).iter().all(|url| url.len() < 9000));
    }

    #[tokio::test]
    async fn a_reply_without_coins_is_an_error_only_when_unreadable() {
        assert!(client(|_| json!({})).0.current(&[ETH.into()]).await.unwrap().is_empty());
        for unreadable in [json!(null), json!([1]), json!({ "coins": 7 })] {
            let error = client(move |_| unreadable.clone()).0.current(&[ETH.into()]).await.unwrap_err();
            assert!(matches!(error, CryptoError::Provider(_)));
        }
    }

    #[tokio::test]
    async fn history_is_priced_at_the_nearest_trusted_point_within_six_hours() {
        let wanted: Vec<PriceAt> =
            [ETH, SOL, USDC, ETH_USDC, ABSENT].iter().flat_map(|id| [0, 1].map(|n| (id.to_string(), day(n)))).collect();
        let recorded = read_json(HISTORY).unwrap();
        let (llama, calls) = client(move |_| recorded.clone());
        let prices = llama.historical(&wanted).await.unwrap();
        let price = |prices: &HashMap<PriceAt, f64>, id: &str, n| prices.get(&(id.to_string(), day(n))).copied();
        assert_eq!(prices.len(), 8);
        assert_eq!([price(&prices, ETH, 0), price(&prices, ETH, 1)], [Some(3717.31), Some(3627.68)]);
        assert_eq!([price(&prices, SOL, 0), price(&prices, USDC, 1)], [Some(217.75), Some(0.999159)]);
        assert_eq!(coins(&urls(&calls)[0])[ETH], json!([1733788800, 1733875200]));

        let mut recorded = read_json(HISTORY).unwrap();
        // Seven hours off, five hours off, a doubtful one, and one moment with no point of its own.
        recorded["coins"][ETH]["prices"][1]["timestamp"] = json!(1733875200 + 7 * 3600);
        recorded["coins"][SOL]["prices"][1]["timestamp"] = json!(1733875200 - 5 * 3600);
        recorded["coins"][USDC]["prices"][0]["confidence"] = json!(0.5);
        recorded["coins"][ETH_USDC]["prices"].as_array_mut().unwrap().remove(0);
        let prices = client(move |_| recorded.clone()).0.historical(&wanted).await.unwrap();
        assert_eq!([price(&prices, ETH, 0), price(&prices, ETH, 1)], [Some(3717.31), None]);
        assert_eq!(price(&prices, SOL, 1), Some(213.81));
        assert_eq!([price(&prices, USDC, 0), price(&prices, USDC, 1)], [None, Some(0.999159)]);
        assert_eq!([price(&prices, ETH_USDC, 0), price(&prices, ETH_USDC, 1)], [None, Some(0.999159)]);
    }

    #[tokio::test]
    async fn a_long_history_is_split_by_the_length_of_the_url() {
        let (client, calls) = client(|url| {
            let Value::Object(asked) = coins(url) else { panic!("an object is asked") };
            let point = |at: &Value| json!({ "timestamp": at, "price": 2000, "confidence": 0.99 });
            let series = |at: Value| json!({ "prices": at.as_array().unwrap().iter().map(point).collect::<Vec<_>>() });
            json!({ "coins": asked.into_iter().map(|(id, at)| (id, series(at))).collect::<Map<_, _>>() })
        });
        let at = |id: &str, i| (id.to_string(), day(0) + TimeDelta::minutes(i));
        let wanted: Vec<PriceAt> = (0..1500).map(|i| at(ETH, i)).chain((0..5).map(|i| at(SOL, i))).collect();
        assert_eq!(client.historical(&wanted).await.unwrap().len(), 1505);
        let urls = urls(&calls);
        assert!(urls.len() > 1 && urls.iter().all(|url| url.len() <= MAX_URL_LENGTH));
        assert!(urls[0].len() > MAX_URL_LENGTH - 20, "a call is filled before the next one starts");
        assert!(client.historical(&[]).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn symbols_come_in_capitals_and_odd_ones_are_left_out() {
        let recorded = read_json(CURRENT).unwrap();
        let mint = USDC.split_once(':').unwrap().1.to_string();
        let symbols = client(move |_| recorded.clone()).0.solana_symbols(&[mint.clone(), "unknown".into()]).await;
        assert_eq!(symbols.unwrap(), HashMap::from([(mint, "USDC".to_string())]));
        let odd = json!({ "coins": {
            "solana:a": { "symbol": "" }, "solana:b": { "symbol": "X".repeat(33) }, "solana:c": { "symbol": 7 },
            "solana:d": { "symbol": "ok" }, "solana:e": { "symbol": "a\0" },
        } });
        let symbols = client(move |_| odd.clone()).0.solana_symbols(&["a", "b", "c", "d", "e"].map(String::from)).await;
        assert_eq!(symbols.unwrap(), HashMap::from([("d".to_string(), "OK".to_string())]));
    }
}
