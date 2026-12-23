//! `crypto-probe`: reads the holdings and up to three history pages of one public address from the live providers, with
//! the keys from .env, and prints them with USD values. With `--record` every reply is written to
//! `<dir>/<n>-<method>.json`, with the keys removed, ready to be turned into test fixtures. It never writes to the
//! database.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::future::ready;
use serde_json::Value;

use super::chain::{Chain, Family, contains_secret};
use super::http::{Fetch, Reply};
use super::prices::{PriceAt, price_id};
use super::runtime::Providers;
use super::types::{ChainTransfer, CryptoError, HistoryPage};
use super::units::{raw_to_decimal, usd_minor_of};
use crate::clock::iso;
use crate::deps::Deps;
use crate::errors::{ApiError, Res};

const HISTORY_PAGES: usize = 3;
const USAGE: &str = "Usage: magnetary-server crypto-probe <solana|ethereum> <address> [--record <dir>]";

/// What the traced calls did, for the checks printed at the end.
#[derive(Default)]
struct Trace {
    calls: usize,
    /// The last failed HTTP reply's body.
    failure: Option<String>,
}

type SharedTrace = Arc<Mutex<Trace>>;

/// The JSON-RPC method of a request, or the DefiLlama path for a GET.
fn method_of(url: &str, body: Option<&Value>) -> String {
    if let Some(method) = body.and_then(|body| body["method"].as_str()) {
        return method.to_string();
    }
    let path = url::Url::parse(url).map(|url| url.path().to_string()).unwrap_or_default();
    let path: Vec<&str> = path.split('/').filter(|part| !part.is_empty()).collect();
    match path[..] {
        ["prices", kind, ..] => format!("prices-{kind}"),
        [first, ..] => first.to_string(),
        [] => "request".to_string(),
    }
}

/// `fetch`, counting the calls and writing each reply to the record folder, without the key.
fn traced(fetch: Fetch, trace: SharedTrace, key: String, record: Option<PathBuf>) -> Fetch {
    Fetch::new(move |url, body| {
        let (fetch, trace, key, record) = (fetch.clone(), trace.clone(), key.clone(), record.clone());
        async move {
            let reply = fetch.send(&url, body.as_ref()).await?;
            let text = redact(&reply.body.await?, &key);
            let mut trace = trace.lock().expect("no holder panics");
            trace.calls += 1;
            if !(200..300).contains(&reply.status) {
                trace.failure = Some(text.chars().take(500).collect());
            }
            if let Some(folder) = record {
                let file = folder.join(format!("{}-{}.json", trace.calls, method_of(&url, body.as_ref())));
                if let Err(error) = fs::write(&file, &text) {
                    eprintln!("Could not write {}: {error}", file.display());
                }
            }
            Some(Reply { body: ready(Some(text)).boxed(), ..reply_head(reply.status, reply.retry_after) })
        }
        .boxed()
    })
}

fn reply_head(status: u16, retry_after: Option<String>) -> Reply {
    Reply { status, retry_after, body: ready(None).boxed() }
}

fn redact(text: &str, key: &str) -> String {
    if key.is_empty() { text.to_string() } else { text.replace(key, "<key>") }
}

/// 123456 → $1,234.56
fn usd(cents: i64) -> String {
    let dollars = (cents / 100).to_string();
    let grouped: Vec<&str> =
        dollars.as_bytes().rchunks(3).rev().map(|digits| std::str::from_utf8(digits).unwrap_or_default()).collect();
    format!("${}.{:02}", grouped.join(","), cents % 100)
}

struct Probe {
    providers: Providers,
    chain: Chain,
    address: String,
}

impl Probe {
    async fn print_holdings(&self) -> Result<(), CryptoError> {
        let holdings = match self.chain {
            Chain::Solana => self.providers.solana.holdings(&self.address).await?,
            chain => self.providers.evm.holdings(&self.address, chain).await?,
        };
        let ids: Vec<String> = holdings.iter().map(|holding| price_id(self.chain, &holding.token)).collect();
        let quotes = self.providers.prices.current(&ids).await?;
        println!("\nHoldings ({})", holdings.len());
        for (holding, id) in holdings.iter().zip(&ids) {
            let priced = quotes.get(id).and_then(|price| {
                Some(format!("{} at ${price}", usd(usd_minor_of(&holding.amount_raw, holding.decimals, *price)?)))
            });
            let symbol = if holding.symbol.is_empty() { "(no symbol)" } else { &holding.symbol };
            let amount = raw_to_decimal(&holding.amount_raw, holding.decimals);
            println!("  {symbol}  {amount}  {}  {}", priced.as_deref().unwrap_or("no price"), holding.token);
        }
        Ok(())
    }

    async fn history_page(&self, cursor: Option<&str>) -> Result<HistoryPage, CryptoError> {
        match self.chain {
            Chain::Solana => self.providers.solana.history_page(&self.address, cursor).await,
            chain => self.providers.evm.history_page(&self.address, chain, cursor).await,
        }
    }

    async fn print_history(&self) -> Result<(), CryptoError> {
        let mut transfers: Vec<ChainTransfer> = vec![];
        let mut cursor: Option<String> = None;
        for number in 1..=HISTORY_PAGES {
            let page = self.history_page(cursor.as_deref()).await?;
            let state = if page.done { "caught up" } else { "more to read" };
            println!("  page {number}: {} transfers, {state}", page.transfers.len());
            transfers.extend(page.transfers);
            cursor = page.cursor;
            if page.done {
                break;
            }
        }
        let wanted: Vec<PriceAt> = transfers.iter().map(|t| (price_id(self.chain, &t.token), t.at)).collect();
        let quotes = self.providers.prices.historical(&wanted).await?;
        println!("\nLedger ({} transfers)", transfers.len());
        for (transfer, want) in transfers.iter().zip(&wanted) {
            let value =
                quotes.get(want).and_then(|price| usd_minor_of(&transfer.amount_raw, transfer.decimals, *price));
            let name = if transfer.symbol.is_empty() { &transfer.token } else { &transfer.symbol };
            let amount = raw_to_decimal(&transfer.amount_raw, transfer.decimals);
            let value = value.map_or("no price".to_string(), usd);
            println!("  {}  {:<3}  {amount} {name}  {value}", iso(transfer.at), transfer.direction.id());
        }
        Ok(())
    }
}

/// Whether Alchemy's Solana history call works for this key and plan, which the docs alone don't settle. `history` is
/// None when the holdings failed first, else what went wrong with it, if anything.
fn print_solana_checks(history: Option<Option<&str>>) {
    println!("\nChecks for Alchemy Solana");
    match history {
        None => {
            println!("  getTransactionsForAddress: not checked, the holdings call failed first.");
            println!("  maxSupportedTransactionVersion 0: not checked.");
        }
        Some(None) => {
            println!("  getTransactionsForAddress: answered on this plan.");
            println!("  maxSupportedTransactionVersion 0: accepted.");
        }
        Some(Some(message)) => {
            println!("  getTransactionsForAddress: NOT answered. {message}");
            let lower = message.to_lowercase();
            let refused = lower.contains("maxsupportedtransactionversion") || lower.contains("transaction version");
            println!(
                "  maxSupportedTransactionVersion 0: {}",
                if refused {
                    "REFUSED. The history call has to send another value."
                } else {
                    "not decided, the call failed for another reason."
                }
            );
        }
    }
}

pub async fn run(deps: &Deps, args: &[&str]) -> Res<()> {
    let (args, folder) = match args {
        [chain, address] => ([*chain, *address], None),
        [chain, address, "--record", folder] | ["--record", folder, chain, address] => {
            ([*chain, *address], Some(*folder))
        }
        _ => return Err(ApiError::other(USAGE)),
    };
    let chain = Chain::ALL.into_iter().find(|chain| chain.id() == args[0]).ok_or_else(|| ApiError::other(USAGE))?;
    // Never echo the argument: it could be a private key or a seed phrase pasted by mistake.
    if contains_secret(args[1]) {
        return Err(ApiError::other(
            "That looks like a private key or a seed phrase. Only a public address is accepted.",
        ));
    }
    let address = Family::of(chain)
        .normalize_address(args[1])
        .ok_or_else(|| ApiError::other(format!("That isn’t a valid {chain} address.")))?;
    if let Some(folder) = folder {
        fs::create_dir_all(folder).map_err(ApiError::other)?;
    }

    let key = deps.env.get("ALCHEMY_API_KEY").unwrap_or_default();
    let trace = SharedTrace::default();
    let fetch =
        traced(Fetch::over(&deps.http), trace.clone(), key.clone(), folder.map(|folder| Path::new(folder).into()));
    let probe = Probe { providers: Providers::new(&fetch, &deps.env, None), chain, address };
    // Safe to print: never a key, and a failed HTTP reply's body when there is one.
    let readable = |error: &CryptoError| {
        let failure = trace.lock().expect("no holder panics").failure.clone();
        let reply = failure.filter(|_| matches!(error, CryptoError::Provider(_) | CryptoError::Refused(_)));
        redact(&error.to_string(), &key) + &reply.map_or(String::new(), |body| format!(" The server said: {body}"))
    };

    println!(
        "Probing {chain} address {}{}",
        probe.address,
        folder.map_or(String::new(), |to| format!(", recording to {to}"))
    );
    let (failure, history) = match probe.print_holdings().await {
        Err(error) => (Some(readable(&error)), None),
        Ok(()) => {
            println!("\nHistory");
            let failed = probe.print_history().await.err().map(|error| readable(&error));
            (failed.as_ref().map(|message| format!("History failed. {message}")), Some(failed))
        }
    };
    let calls = trace.lock().expect("no holder panics").calls;
    if chain == Chain::Solana && calls > 0 {
        print_solana_checks(history.as_ref().map(Option::as_deref));
    }
    if folder.is_some() {
        println!("\nRecorded {calls} responses.");
    }
    failure.map_or(Ok(()), |message| Err(ApiError::other(message)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn money_and_file_names_read_well() {
        assert_eq!([0, 5, 123_456, 123_456_789].map(usd), ["$0.00", "$0.05", "$1,234.56", "$1,234,567.89"]);
        let rpc = serde_json::json!({ "method": "getBalance" });
        assert_eq!(method_of("https://x.test/v2/k", Some(&rpc)), "getBalance");
        assert_eq!(method_of("https://llama.test/prices/current/a,b", None), "prices-current");
        assert_eq!(method_of("https://llama.test/batchHistorical?coins=1", None), "batchHistorical");
        assert_eq!(redact("key SECRET", "SECRET"), "key <key>");
    }
}
