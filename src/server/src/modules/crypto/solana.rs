//! Solana wallets through Alchemy.

use std::collections::HashMap;
use std::sync::LazyLock;

use chrono::DateTime;
use num_bigint::BigInt;
use num_bigint::Sign::{Minus, NoSign};
use regex::{Captures, Regex};
use serde_json::{Value, json};

use super::chain::{Chain, NATIVE_TOKEN};
use super::http::Client;
use super::prices::PriceClient;
use super::types::{ChainTransfer, CryptoError, Direction, HistoryPage, Holding, decimals_of};
use crate::shared::money::MAX_SAFE_INTEGER;
use crate::shared::text::read_json;

const MISSING_KEY: &str = "Add ALCHEMY_API_KEY to .env to sync Solana wallets.";
const UNREADABLE: &str = "Alchemy sent a Solana reply this app can’t read.";
const SOL_DECIMALS: i32 = 9;
const HISTORY_PAGE_SIZE: u32 = 100;
/// The two programs that own token accounts: SPL Token and Token-2022.
const TOKEN_PROGRAMS: [&str; 2] =
    ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];

/// `read_json` for a Solana RPC reply, with the integers that can pass 2^53 (token `balance`, `lamports`,
/// `getBalance`'s `value`, and the lamport balance arrays of a transaction) quoted first so they keep every digit.
fn read_reply(text: &str) -> Option<Value> {
    static FIELDS: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"("(?:balance|lamports|value)"\s*:\s*)(-?[0-9]+)([^0-9.eE])"#).expect("a tested pattern")
    });
    static ARRAYS: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"("(?:preBalances|postBalances)"\s*:\s*)\[([^\]]*)\]"#).expect("a tested pattern")
    });
    static INTEGERS: LazyLock<Regex> = LazyLock::new(|| Regex::new("-?[0-9][0-9.eE+-]*").expect("a tested pattern"));
    let text = FIELDS.replace_all(text, r#"$1"$2"$3"#);
    let quoted = |found: &Captures| format!("{}[{}]", &found[1], INTEGERS.replace_all(&found[2], r#""$0""#));
    read_json(&ARRAYS.replace_all(&text, quoted))
}

/// A provider's amount: a digit string, or a whole number JSON holds exactly.
fn integer_of(value: &Value) -> Option<BigInt> {
    match value {
        Value::String(text) if text.bytes().all(|b| b.is_ascii_digit()) => text.parse().ok(),
        Value::Number(n) => n.as_u64().filter(|n| *n <= MAX_SAFE_INTEGER as u64).map(BigInt::from),
        _ => None,
    }
}

/// Amounts added up by mint, in the order the mints first came.
#[derive(Default)]
struct ByMint {
    list: Vec<(String, BigInt, i32)>,
    place: HashMap<String, usize>,
}

impl ByMint {
    fn add(&mut self, mint: &str, amount: BigInt, decimals: i32) {
        match self.place.get(mint) {
            Some(place) => self.list[*place].1 += amount,
            None => {
                self.place.insert(mint.to_string(), self.list.len());
                self.list.push((mint.to_string(), amount, decimals));
            }
        }
    }
}

/// What a successful transaction (`getTransactionsForAddress` with full details, `jsonParsed`) moved into or out of
/// `address`: its SOL change and one entry per token mint, by balance difference. The fee is added back when the wallet
/// paid it, because gas is not a transfer. A transaction this app can't read gives nothing: it is not allowed to stop
/// the whole history.
fn ledger(tx: &Value, address: &str) -> Vec<ChainTransfer> {
    let (meta, transaction) = (&tx["meta"], &tx["transaction"]);
    let at = tx["blockTime"].as_i64().and_then(|seconds| DateTime::from_timestamp(seconds, 0));
    let (Some(tx_id), Some(keys), Some(at)) =
        (transaction["signatures"][0].as_str(), transaction["message"]["accountKeys"].as_array(), at)
    else {
        return vec![];
    };
    if !meta.is_object() || !meta["err"].is_null() {
        return vec![];
    }

    let sol = || {
        let index = keys.iter().position(|key| key["pubkey"] == address)?;
        let fee = if index == 0 { integer_of(&meta["fee"])? } else { BigInt::ZERO };
        Some(integer_of(&meta["postBalances"][index])? - integer_of(&meta["preBalances"][index])? + fee)
    };
    let mut tokens = ByMint::default();
    for (balances, sign) in [(&meta["postTokenBalances"], 1), (&meta["preTokenBalances"], -1)] {
        for balance in balances.as_array().into_iter().flatten().filter(|balance| balance["owner"] == address) {
            let held = &balance["uiTokenAmount"];
            if let (Some(mint), Some(amount), Some(decimals)) =
                (balance["mint"].as_str(), integer_of(&held["amount"]), decimals_of(&held["decimals"]))
            {
                tokens.add(mint, amount * sign, decimals);
            }
        }
    }

    let native = (NATIVE_TOKEN.to_string(), sol().unwrap_or_default(), SOL_DECIMALS);
    let moved = std::iter::once(native).chain(tokens.list).filter(|(_, change, _)| change.sign() != NoSign);
    moved
        .map(|(token, change, decimals)| ChainTransfer {
            tx_id: tx_id.to_string(),
            seq: token.clone(),
            symbol: if token == NATIVE_TOKEN { Chain::Solana.native_symbol().to_string() } else { String::new() },
            token,
            decimals,
            direction: if change.sign() == Minus { Direction::Out } else { Direction::In },
            amount_raw: change.magnitude().to_string(),
            at,
        })
        .collect()
}

pub struct SolanaProvider {
    /// Spaces the RPC calls.
    pub rpc: Client,
    /// Alchemy's Solana endpoint without the key: `https://solana-mainnet.g.alchemy.com/v2`.
    pub url: String,
    pub key: Option<String>,
    /// Knows the symbols of token mints; one it lacks shows by its address.
    pub prices: PriceClient,
}

impl SolanaProvider {
    fn key(&self) -> Result<&str, CryptoError> {
        self.key.as_deref().ok_or(CryptoError::MissingKey(MISSING_KEY))
    }

    async fn call(&self, method: &str, params: Value) -> Result<Value, CryptoError> {
        self.rpc.alchemy(&self.url, self.key()?, "Solana ", method, params, read_reply).await
    }

    pub async fn holdings(&self, address: &str) -> Result<Vec<Holding>, CryptoError> {
        let unreadable = || CryptoError::provider(UNREADABLE);
        let lamports = integer_of(&self.call("getBalance", json!([address])).await?["value"]).ok_or_else(unreadable)?;

        // A wallet can hold one mint in several accounts, so amounts add up by mint.
        let mut tokens = ByMint::default();
        for program in TOKEN_PROGRAMS {
            let params = json!([address, { "programId": program }, { "encoding": "jsonParsed" }]);
            let result = self.call("getTokenAccountsByOwner", params).await?;
            for account in result["value"].as_array().ok_or_else(unreadable)? {
                let info = &account["account"]["data"]["parsed"]["info"];
                let held = &info["tokenAmount"];
                let amount = Some(&held["amount"]).filter(|amount| amount.is_string()).and_then(integer_of);
                if let (Some(mint), Some(amount), Some(decimals)) =
                    (info["mint"].as_str(), amount, decimals_of(&held["decimals"]))
                    && amount != BigInt::ZERO
                {
                    tokens.add(mint, amount, decimals);
                }
            }
        }
        let mints: Vec<String> = tokens.list.iter().map(|(mint, ..)| mint.clone()).collect();
        let mut symbols = if mints.is_empty() { HashMap::new() } else { self.prices.solana_symbols(&mints).await? };

        let sol = Holding {
            token: NATIVE_TOKEN.to_string(),
            symbol: Chain::Solana.native_symbol().to_string(),
            name: Chain::Solana.name().to_string(),
            decimals: SOL_DECIMALS,
            amount_raw: lamports.to_string(),
            logo: None,
        };
        let tokens = tokens.list.into_iter().map(|(mint, amount, decimals)| Holding {
            symbol: symbols.remove(&mint).unwrap_or_default(),
            token: mint,
            name: String::new(),
            decimals,
            amount_raw: amount.to_string(),
            logo: None,
        });
        Ok((lamports != BigInt::ZERO).then_some(sol).into_iter().chain(tokens).collect())
    }

    /// The cursor is `page:<token>` inside a run and `slot:<number>`, the last slot read, once it is done.
    pub async fn history_page(&self, address: &str, cursor: Option<&str>) -> Result<HistoryPage, CryptoError> {
        self.key()?;
        let mut config = json!({
            "transactionDetails": "full",
            "encoding": "jsonParsed",
            "maxSupportedTransactionVersion": 0,
            "sortOrder": "asc",
            "limit": HISTORY_PAGE_SIZE,
            "filters": { "status": "any", "tokenAccounts": "balanceChanged" },
        });
        if let Some(cursor) = cursor {
            if let Some(token) = cursor.strip_prefix("page:") {
                config["paginationToken"] = json!(token);
            } else if let Some(slot) = cursor.strip_prefix("slot:").and_then(|slot| slot.parse::<u64>().ok()) {
                config["filters"]["slot"] = json!({ "gt": slot });
            } else {
                return Err(CryptoError::provider(
                    "The sync position for this wallet isn’t one Solana can resume from.",
                ));
            }
        }

        let result = self.call("getTransactionsForAddress", json!([address, config])).await?;
        let data = result["data"].as_array().ok_or_else(|| CryptoError::provider(UNREADABLE))?;
        let transfers = data.iter().flat_map(|tx| ledger(tx, address)).collect();
        if let Some(token) = result["paginationToken"].as_str().filter(|token| !token.is_empty()) {
            return Ok(HistoryPage { transfers, cursor: Some(format!("page:{token}")), done: false });
        }
        let slot = data.last().and_then(|tx| tx["slot"].as_u64());
        let cursor = slot.map(|slot| format!("slot:{slot}")).or_else(|| cursor.map(String::from));
        Ok(HistoryPage { transfers, cursor, done: true })
    }
}

#[cfg(test)]
mod tests {
    use super::super::http::Reply;
    use super::super::http::fake::{Calls, bodies, provider, reply};
    use super::*;
    use crate::clock::iso;

    const WALLET: &str = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
    const USDC: &str = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const JITOSOL: &str = "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn";
    const PAGE_1: &str = include_str!("../../../test/fixtures/crypto/solana-txs-page1.json");
    const PAGE_2: &str = include_str!("../../../test/fixtures/crypto/solana-txs-page2.json");

    fn solana(answer: impl Fn(&Value) -> Option<Reply> + Send + Sync + 'static) -> (SolanaProvider, Calls) {
        let (fetch, calls) = provider(move |_, body| answer(body));
        let (llama, _) = provider(|_, _| {
            reply(200, &json!({ "coins": { (format!("solana:{USDC}")): { "symbol": "usdc" } } }).to_string())
        });
        let prices = PriceClient::new(Client::new(&llama, 0), "https://llama.test".into());
        let url = "https://solana.test/v2".to_string();
        (SolanaProvider { rpc: Client::new(&fetch, 0), url, key: Some("SECRET".into()), prices }, calls)
    }

    fn result(result: Value) -> Option<Reply> {
        reply(200, &json!({ "jsonrpc": "2.0", "id": 1, "result": result }).to_string())
    }

    fn holding(token: &str, symbol: &str, name: &str, decimals: i32, amount_raw: &str) -> Holding {
        let [token, symbol, name, amount_raw] = [token, symbol, name, amount_raw].map(String::from);
        Holding { token, symbol, name, decimals, amount_raw, logo: None }
    }

    fn account(mint: Value, amount: Value, decimals: Value) -> Value {
        let info = json!({ "mint": mint, "tokenAmount": { "amount": amount, "decimals": decimals } });
        json!({ "account": { "data": { "parsed": { "info": info } } } })
    }

    fn transaction(page: &str, signature: &str) -> Value {
        let page = read_reply(page).unwrap();
        let mut found = page["result"]["data"].as_array().unwrap().iter();
        found.find(|tx| tx["transaction"]["signatures"][0] == signature).unwrap().clone()
    }

    /// Each entry's token, direction and amount, with `+` for in.
    fn moves(transfers: &[ChainTransfer]) -> Vec<(&str, String)> {
        let sign = |t: &ChainTransfer| if t.direction == Direction::In { '+' } else { '-' };
        transfers.iter().map(|t| (t.token.as_str(), format!("{}{}", sign(t), t.amount_raw))).collect()
    }

    #[test]
    fn a_reply_keeps_every_digit() {
        let text = r#"{"balance":9007199254740993,"nested":{"lamports":18014398509481985},"value":99007199254740995,
            "preBalances":[99999999999999999999999,5],"postBalances": [ 7 ],"price":56.47943,"fee":5000,
            "note":"balance: 12","decimals":9,"other":{"value":[1],"balance":1.5}}"#;
        let read = json!({
            "balance": "9007199254740993", "nested": { "lamports": "18014398509481985" },
            "value": "99007199254740995", "preBalances": ["99999999999999999999999", "5"], "postBalances": ["7"],
            "price": 56.47943, "fee": 5000, "note": "balance: 12", "decimals": 9,
            "other": { "value": [1], "balance": 1.5 },
        });
        assert_eq!(read_reply(text), Some(read));
    }

    #[tokio::test]
    async fn holdings_are_sol_and_the_tokens_of_both_programs() {
        let (solana, calls) = solana(|body| match (&body["method"], &body["params"][1]["programId"]) {
            (method, _) if method == "getBalance" => {
                reply(200, include_str!("../../../test/fixtures/crypto/solana-balance.json"))
            }
            (_, program) if program == TOKEN_PROGRAMS[0] => {
                reply(200, include_str!("../../../test/fixtures/crypto/solana-token-accounts.json"))
            }
            _ => result(json!({ "value": [
                account(json!("mint2022"), json!("42"), json!(2)), account(json!(USDC), json!("3"), json!(6)),
                // None of these can be read, or holds anything.
                null, {}, { "account": { "data": "base64" } }, account(json!(7), json!("10"), json!(6)),
                account(json!("bad"), json!(10), json!(6)), account(json!("bad"), json!("1.5"), json!(6)),
                account(json!("bad"), json!("10"), json!(4000)), account(json!("none"), json!("0"), json!(6)),
            ] })),
        });
        let expected = [
            holding("native", "SOL", "Solana", 9, "1500000000"),
            holding(JITOSOL, "", "", 9, "9007199254740993"),
            holding(USDC, "USDC", "", 6, "1234570"),
            holding("mint2022", "", "", 2, "42"),
        ];
        assert_eq!(solana.holdings(WALLET).await.unwrap(), expected);
        let sent = bodies(&calls);
        assert_eq!(sent[0]["params"], json!([WALLET]));
        assert_eq!(
            sent[2]["params"],
            json!([WALLET, { "programId": TOKEN_PROGRAMS[1] }, { "encoding": "jsonParsed" }])
        );
    }

    #[tokio::test]
    async fn an_unreadable_reply_is_a_provider_error() {
        let (empty, _) = solana(|_| result(json!({ "value": 0, "data": [] })));
        assert!(matches!(empty.holdings(WALLET).await, Err(CryptoError::Provider(_))));
        let (solana, _) = solana(|_| result(json!({ "context": {} })));
        assert!(matches!(solana.holdings(WALLET).await, Err(CryptoError::Provider(_))));
        assert!(matches!(solana.history_page(WALLET, None).await, Err(CryptoError::Provider(_))));
    }

    #[test]
    fn a_ledger_is_the_balance_differences_without_the_fee() {
        let of = |page, signature: &str| ledger(&transaction(page, signature), WALLET);
        let received = of(PAGE_1, "sigReceivedUsdc");
        assert_eq!(moves(&received), [(USDC, "+2000000".into())]);
        assert_eq!((received[0].seq.as_str(), received[0].symbol.as_str(), received[0].decimals), (USDC, "", 6));
        assert_eq!(iso(received[0].at), "2025-01-06T10:30:20.000Z");
        assert_eq!(moves(&of(PAGE_1, "sigSentSol")), [("native", "-1000000".into())]);
        let swap = of(PAGE_2, "sigSwapUsdcToSol");
        assert_eq!(moves(&swap), [("native", "+2000000".into()), (USDC, "-3000000".into())]);
        assert_eq!((swap[0].symbol.as_str(), swap[0].decimals), ("SOL", 9));
        // Someone else paid the fee.
        assert_eq!(moves(&of(PAGE_2, "sigReceivedSol")), [("native", "+3000000".into())]);
        assert_eq!(of(PAGE_1, "sigFailed"), []);
    }

    #[test]
    fn a_ledger_is_exact_above_2_to_the_53() {
        let mut tx = transaction(PAGE_1, "sigSentSol");
        let (pre, sent) = (1u64 << 54, (1u64 << 53) + 1);
        tx["meta"]["preBalances"] = json!([pre.to_string()]);
        tx["meta"]["postBalances"] = json!([(pre - sent - 5000).to_string()]);
        assert_eq!(moves(&ledger(&tx, WALLET)), [("native", "-9007199254740993".into())]);
    }

    #[test]
    fn a_ledger_skips_what_it_cannot_read() {
        let sent = transaction(PAGE_1, "sigSentSol");
        for (at, value) in [
            ("/blockTime", json!(null)),
            ("/transaction/signatures", json!([])),
            ("/transaction/message", json!({})),
            ("/transaction", json!(null)),
            ("/meta", json!(null)),
            ("/meta/postBalances", json!([])),
            ("/meta/preBalances", json!([null])),
            ("/meta/fee", json!(null)),
        ] {
            let mut tx = sent.clone();
            *tx.pointer_mut(at).unwrap() = value;
            assert_eq!(ledger(&tx, WALLET), [], "{at}");
        }
        assert_eq!(ledger(&json!(null), WALLET), []);

        let tx = transaction(PAGE_1, "sigReceivedUsdc");
        let mut damaged = tx.clone();
        let balances = damaged["meta"]["postTokenBalances"].as_array_mut().unwrap();
        for held in [
            json!(null),
            json!({ "decimals": 9 }),
            json!({ "amount": "lots", "decimals": 9 }),
            json!({ "amount": "5" }),
        ] {
            balances.insert(0, json!({ "mint": JITOSOL, "owner": WALLET, "uiTokenAmount": held }));
        }
        balances.insert(0, json!(null));
        assert_eq!(ledger(&damaged, WALLET), ledger(&tx, WALLET));
    }

    #[tokio::test]
    async fn history_walks_the_pages_then_asks_after_the_last_slot() {
        let (solana, calls) = solana(|body| {
            let config = &body["params"][1];
            match () {
                _ if config["filters"]["slot"].is_object() => result(json!({ "data": [], "paginationToken": null })),
                _ if config["paginationToken"].is_string() => reply(200, PAGE_2),
                _ => reply(200, PAGE_1),
            }
        });
        let first = solana.history_page(WALLET, None).await.unwrap();
        assert_eq!((first.cursor.as_deref(), first.done), (Some("page:315073600:3"), false));
        assert_eq!(moves(&first.transfers), [(USDC, "+2000000".into()), ("native", "-1000000".into())]);
        let second = solana.history_page(WALLET, first.cursor.as_deref()).await.unwrap();
        assert_eq!((second.cursor.as_deref(), second.done), (Some("slot:315074000"), true));
        assert_eq!(second.transfers.len(), 3);
        let third = solana.history_page(WALLET, second.cursor.as_deref()).await.unwrap();
        assert_eq!(third, HistoryPage { transfers: vec![], cursor: second.cursor, done: true });

        let sent: Vec<Value> = bodies(&calls).iter().map(|body| body["params"][1].clone()).collect();
        let first = json!({
            "transactionDetails": "full", "encoding": "jsonParsed", "maxSupportedTransactionVersion": 0,
            "sortOrder": "asc", "limit": 100, "filters": { "status": "any", "tokenAccounts": "balanceChanged" },
        });
        assert_eq!(sent[0], first);
        assert_eq!(sent[1]["paginationToken"], "315073600:3");
        assert_eq!(sent[2]["filters"]["slot"], json!({ "gt": 315074000 }));
    }

    #[tokio::test]
    async fn history_keeps_its_cursor_and_refuses_one_it_did_not_make() {
        let (solana, calls) = solana(|_| result(json!({ "data": [null, { "meta": null, "blockTime": 1 }] })));
        let page = solana.history_page(WALLET, Some("slot:7")).await.unwrap();
        assert_eq!(page, HistoryPage { transfers: vec![], cursor: Some("slot:7".into()), done: true });
        for bad in ["eth:12", "slot:", "slot:x", "slot", "{}"] {
            assert!(matches!(solana.history_page(WALLET, Some(bad)).await, Err(CryptoError::Provider(_))), "{bad}");
        }
        assert_eq!(bodies(&calls).len(), 1);
    }

    #[tokio::test]
    async fn without_a_key_it_says_which_one_and_calls_nobody() {
        let (mut solana, calls) = solana(|_| None);
        solana.key = None;
        let holdings = solana.holdings(WALLET).await.unwrap_err();
        let history = solana.history_page(WALLET, Some("odd")).await.unwrap_err();
        for error in [holdings, history] {
            assert!(matches!(error, CryptoError::MissingKey(MISSING_KEY)));
        }
        assert!(bodies(&calls).is_empty());
    }
}
