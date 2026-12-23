//! Ethereum wallets through Alchemy.

use std::collections::HashMap;

use chrono::{DateTime, SubsecRound, Utc};
use num_bigint::BigUint;
use serde_json::{Value, json};
use sqlx::PgPool;

use super::chain::{Chain, NATIVE_TOKEN};
use super::http::Client;
use super::prices::unique;
use super::types::{ChainTransfer, CryptoError, Direction, HistoryPage, Holding, decimals_of, logo_url};
use crate::shared::text::read_json;

const MISSING_KEY: &str = "Add ALCHEMY_API_KEY to .env to sync Ethereum wallets.";
const NATIVE_DECIMALS: i32 = 18;
const BALANCES_PAGE_SIZE: u32 = 100;
const HISTORY_PAGE_SIZE: &str = "0x3e8";

/// Alchemy's network name of an EVM chain.
fn slug(chain: Chain) -> Result<&'static str, CryptoError> {
    match chain {
        Chain::Ethereum => Ok("eth-mainnet"),
        Chain::Solana => Err(CryptoError::provider(format!("{} isn’t an Ethereum-style chain.", chain.name()))),
    }
}

/// `0x` and at least one hex digit, as Alchemy writes a number.
fn hex_number(value: &Value) -> Option<BigUint> {
    BigUint::parse_bytes(hex_digits(value).filter(|digits| !digits.is_empty())?.as_bytes(), 16)
}

fn hex_digits(value: &Value) -> Option<&str> {
    value.as_str()?.strip_prefix("0x").filter(|digits| digits.bytes().all(|b| b.is_ascii_hexdigit()))
}

/// A hex string from Alchemy. `0x` alone is zero, which some contracts answer for a balance.
fn hex_or_zero(value: &Value, what: &str) -> Result<BigUint, CryptoError> {
    match hex_digits(value) {
        Some("") => Ok(BigUint::ZERO),
        _ => hex_number(value).ok_or_else(|| CryptoError::Provider(format!("Alchemy sent a {what} that isn’t hex."))),
    }
}

/// Postgres text cannot hold a NUL character, and a token's own name or symbol can contain one.
fn text_of(value: &Value) -> String {
    value.as_str().unwrap_or_default().replace('\0', "")
}

/// The decimals a transfer reports, None when it has none, isn't hex, or is outside 0 to 255.
fn hex_decimals(value: &Value) -> Option<i32> {
    hex_number(value).and_then(|decimals| u8::try_from(decimals).ok()).map(i32::from)
}

/// The rows of `alchemy_getAssetTransfers`, when each has the fields every row has.
fn rows_of(result: &Value) -> Option<&Vec<Value>> {
    let readable = |row: &Value| {
        ["hash", "uniqueId", "from", "blockNum"].iter().all(|field| row[*field].is_string())
            && row["rawContract"].is_object()
    };
    result["transfers"].as_array().filter(|rows| rows.iter().all(readable))
}

fn lowercase(value: &Value) -> Option<String> {
    value.as_str().map(str::to_lowercase)
}

/// What the wallet received or sent in `rows`, one entry per row. Gas is not here: it never counts toward ROI.
/// `known_decimals` has the decimals of ERC-20 contracts whose rows carry none. Rows with no known decimals, no time,
/// no amount, a zero amount, or the wallet on both ends (or neither) give no entry. A row's `value` is not used: it is
/// a rounded JSON number.
fn ledger(
    rows: &[Value],
    address: &str,
    chain: Chain,
    known_decimals: &HashMap<String, i32>,
) -> Result<Vec<ChainTransfer>, CryptoError> {
    let own = Some(address.to_lowercase());
    let mut transfers = vec![];
    for row in rows {
        let (from, to) = (lowercase(&row["from"]), lowercase(&row["to"]));
        if from == to || (from != own && to != own) {
            continue;
        }
        let contract = &row["rawContract"];
        let token = match row["category"].as_str() {
            Some("external" | "internal") => Some(NATIVE_TOKEN.to_string()),
            Some("erc20") => lowercase(&contract["address"]).filter(|address| !address.is_empty()),
            _ => None,
        };
        let at = row["metadata"]["blockTimestamp"].as_str().and_then(|at| at.parse::<DateTime<Utc>>().ok());
        let (Some(token), Some(at), false) = (token, at, contract["value"].is_null()) else { continue };
        let amount = hex_or_zero(&contract["value"], "transfer amount")?;
        let native = token == NATIVE_TOKEN;
        let decimals = if native {
            Some(NATIVE_DECIMALS)
        } else {
            hex_decimals(&contract["decimal"]).or_else(|| known_decimals.get(&token).copied())
        };
        let (Some(decimals), true) = (decimals, amount != BigUint::ZERO) else { continue };
        transfers.push(ChainTransfer {
            tx_id: text_of(&row["hash"]),
            seq: text_of(&row["uniqueId"]),
            token,
            symbol: if native { chain.native_symbol().to_string() } else { text_of(&row["asset"]) },
            decimals,
            direction: if from == own { Direction::Out } else { Direction::In },
            amount_raw: amount.to_string(),
            at: at.trunc_subsecs(3),
        });
    }
    Ok(transfers)
}

/// Where a history run stands: the block it targets and the next block to read from for each direction. The cursor is
/// this as JSON.
#[derive(Clone, Debug, PartialEq)]
struct Position {
    head: BigUint,
    sent: BigUint,
    received: BigUint,
}

impl Position {
    fn parse(cursor: &str) -> Result<Position, CryptoError> {
        let read = || {
            let parsed = read_json(cursor)?;
            let block = |field: &str| hex_number(&parsed[field]);
            Some(Position { head: block("head")?, sent: block("out")?, received: block("in")? })
        };
        read().ok_or_else(|| {
            CryptoError::provider("The sync position for this wallet isn’t one Ethereum can resume from.")
        })
    }

    fn cursor(&self) -> Option<String> {
        Some(json!({ "head": hex(&self.head), "out": hex(&self.sent), "in": hex(&self.received) }).to_string())
    }

    fn finished(&self) -> bool {
        self.sent > self.head && self.received > self.head
    }
}

fn hex(value: &BigUint) -> String {
    format!("{value:#x}")
}

#[derive(Clone, sqlx::FromRow)]
struct TokenInfo {
    token: String,
    symbol: String,
    name: String,
    decimals: i32,
    logo: Option<String>,
}

pub struct EvmProvider {
    /// Spaces `alchemy_getAssetTransfers`.
    pub transfers: Client,
    /// Spaces every other call.
    pub rpc: Client,
    /// The Alchemy base URL with `{slug}` where the chain goes, without the key: `https://{slug}.g.alchemy.com/v2`.
    pub url_template: String,
    pub key: Option<String>,
    /// Caches token names and decimals (`token_meta`); None looks each one up again.
    pub cache: Option<PgPool>,
}

impl EvmProvider {
    fn key(&self) -> Result<&str, CryptoError> {
        self.key.as_deref().ok_or(CryptoError::MissingKey(MISSING_KEY))
    }

    async fn call(&self, client: &Client, chain: Chain, method: &str, params: Value) -> Result<Value, CryptoError> {
        let key = self.key()?;
        let url = self.url_template.replacen("{slug}", slug(chain)?, 1);
        client.alchemy(&url, key, "", method, params, read_json).await
    }

    /// Name, symbol and decimals of each contract: from `token_meta` when it is there, else from Alchemy, which is then
    /// stored. A contract that Alchemy refuses or that reports no usable decimals is left out of the answer and is not
    /// stored. Any other failure, such as an HTTP error, fails the call.
    async fn token_info(
        &self,
        chain: Chain,
        contracts: impl IntoIterator<Item = String>,
    ) -> Result<HashMap<String, TokenInfo>, CryptoError> {
        let wanted = unique(contracts);
        let mut known: HashMap<String, TokenInfo> = HashMap::new();
        if let Some(db) = self.cache.as_ref().filter(|_| !wanted.is_empty()) {
            let stored: Vec<TokenInfo> = sqlx::query_as(
                "select token, symbol, name, decimals, logo from token_meta where chain = $1 and token = any($2)",
            )
            .bind(chain)
            .bind(&wanted)
            .fetch_all(db)
            .await?;
            known.extend(stored.into_iter().map(|info| (info.token.clone(), info)));
        }
        for token in wanted {
            if known.contains_key(&token) {
                continue;
            }
            let meta = match self.call(&self.rpc, chain, "alchemy_getTokenMetadata", json!([token])).await {
                Err(CryptoError::Refused(_)) => continue,
                other => other?,
            };
            let Some(decimals) = decimals_of(&meta["decimals"]) else { continue };
            let (symbol, name) = (text_of(&meta["symbol"]), text_of(&meta["name"]));
            let info = TokenInfo { token, symbol, name, decimals, logo: logo_url(&meta["logo"]) };
            if let Some(db) = &self.cache {
                sqlx::query(
                    "insert into token_meta (chain, token, symbol, name, decimals, logo)
                     values ($1, $2, $3, $4, $5, $6) on conflict do nothing",
                )
                .bind(chain)
                .bind(&info.token)
                .bind(&info.symbol)
                .bind(&info.name)
                .bind(info.decimals)
                .bind(&info.logo)
                .execute(db)
                .await?;
            }
            known.insert(info.token.clone(), info);
        }
        Ok(known)
    }

    pub async fn holdings(&self, address: &str, chain: Chain) -> Result<Vec<Holding>, CryptoError> {
        let balance = self.call(&self.rpc, chain, "eth_getBalance", json!([address, "latest"])).await?;
        let balance = hex_or_zero(&balance, "balance")?;

        let mut owned: Vec<(String, BigUint)> = vec![];
        let mut page = json!({ "maxCount": BALANCES_PAGE_SIZE });
        loop {
            let params = json!([address, "erc20", page]);
            let result = self.call(&self.rpc, chain, "alchemy_getTokenBalances", params).await?;
            let balances = result["tokenBalances"]
                .as_array()
                .ok_or_else(|| CryptoError::provider("Alchemy sent a reply without token balances."))?;
            for entry in balances {
                // An entry that failed on Alchemy's side has an `error` and no balance.
                let Some(contract) = lowercase(&entry["contractAddress"]) else { continue };
                if !entry["tokenBalance"].is_null() {
                    let amount = hex_or_zero(&entry["tokenBalance"], "token balance")?;
                    if amount != BigUint::ZERO {
                        owned.push((contract, amount));
                    }
                }
            }
            match result["pageKey"].as_str().filter(|key| !key.is_empty()) {
                Some(key) => page["pageKey"] = json!(key),
                None => break,
            }
        }

        let info = self.token_info(chain, owned.iter().map(|(contract, _)| contract.clone())).await?;
        let native = Holding {
            token: NATIVE_TOKEN.to_string(),
            symbol: chain.native_symbol().to_string(),
            name: chain.name().to_string(),
            decimals: NATIVE_DECIMALS,
            amount_raw: balance.to_string(),
            logo: None,
        };
        let tokens = owned.into_iter().filter_map(|(contract, amount)| {
            let TokenInfo { token, symbol, name, decimals, logo } = info.get(&contract)?.clone();
            Some(Holding { token, symbol, name, decimals, amount_raw: amount.to_string(), logo })
        });
        Ok((balance != BigUint::ZERO).then_some(native).into_iter().chain(tokens).collect())
    }

    async fn latest_block(&self, chain: Chain) -> Result<BigUint, CryptoError> {
        hex_or_zero(&self.call(&self.rpc, chain, "eth_blockNumber", json!([])).await?, "block number")
    }

    /// Reads what the wallet sent up to the head block, then what it received.
    pub async fn history_page(
        &self,
        address: &str,
        chain: Chain,
        cursor: Option<&str>,
    ) -> Result<HistoryPage, CryptoError> {
        self.key()?;
        let mut position = match cursor {
            None => Position { head: self.latest_block(chain).await?, sent: BigUint::ZERO, received: BigUint::ZERO },
            Some(cursor) => Position::parse(cursor)?,
        };
        // The last run is complete: read a new head, and a new run starts from where the last one stopped.
        if position.finished() {
            position.head = self.latest_block(chain).await?.max(position.head);
            if position.finished() {
                return Ok(HistoryPage { transfers: vec![], cursor: position.cursor(), done: true });
            }
        }

        let outgoing = position.sent <= position.head;
        let from_block = if outgoing { &position.sent } else { &position.received };
        let params = json!([{
            "fromBlock": hex(from_block),
            "toBlock": hex(&position.head),
            (if outgoing { "fromAddress" } else { "toAddress" }): address,
            "category": ["external", "internal", "erc20"],
            "excludeZeroValue": true,
            "withMetadata": true,
            "order": "asc",
            "maxCount": HISTORY_PAGE_SIZE,
        }]);
        let result = self.call(&self.transfers, chain, "alchemy_getAssetTransfers", params).await?;
        let rows = rows_of(&result)
            .ok_or_else(|| CryptoError::provider("Alchemy sent a reply without readable transfers."))?;

        // A page key lasts ten minutes, so the next call restarts from the last block seen. The rows of that block come
        // again and are dropped as duplicates when stored.
        let mut next = &position.head + 1u32;
        if result["pageKey"].as_str().is_some_and(|key| !key.is_empty()) {
            next = rows.last().map_or(Ok(BigUint::ZERO), |row| hex_or_zero(&row["blockNum"], "block number"))?;
            if next <= *from_block {
                return Err(CryptoError::provider("Alchemy sent a full page that doesn’t get past its first block."));
            }
        }
        *(if outgoing { &mut position.sent } else { &mut position.received }) = next;

        let unknown = rows
            .iter()
            .filter(|row| row["category"] == "erc20" && hex_decimals(&row["rawContract"]["decimal"]).is_none())
            .filter_map(|row| lowercase(&row["rawContract"]["address"]).filter(|address| !address.is_empty()));
        let info = self.token_info(chain, unknown).await?;
        let known_decimals = info.into_iter().map(|(token, info)| (token, info.decimals)).collect();
        Ok(HistoryPage {
            transfers: ledger(rows, address, chain, &known_decimals)?,
            cursor: position.cursor(),
            done: position.finished(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::super::http::Reply;
    use super::super::http::fake::{Calls, bodies, provider, reply};
    use super::*;
    use crate::clock::iso;

    const WALLET: &str = "0xd8da6bf26964af9d7eed9e03e53415d37aa96045";
    const OTHER: &str = "0x28c6c06298d514db089934071355e5743bf21d60";
    const USDC: &str = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48";
    const DAI: &str = "0x6b175474e89094c44da98b954eedeac495271d0f";
    const LINK: &str = "0x514910771af9ca656af840dff83e8264ecf986ca";
    const BALANCE: &str = include_str!("../../../test/fixtures/crypto/alchemy-balance.json");
    const BALANCES: &str = include_str!("../../../test/fixtures/crypto/alchemy-token-balances.json");
    const METADATA: &str = include_str!("../../../test/fixtures/crypto/alchemy-token-metadata.json");
    const HEAD: &str = include_str!("../../../test/fixtures/crypto/alchemy-block-number.json");
    const FROM_1: &str = include_str!("../../../test/fixtures/crypto/alchemy-transfers-from-page1.json");
    const FROM_2: &str = include_str!("../../../test/fixtures/crypto/alchemy-transfers-from-page2.json");
    const TO: &str = include_str!("../../../test/fixtures/crypto/alchemy-transfers-to.json");

    fn evm(answer: impl Fn(&str, &Value) -> Option<Reply> + Send + Sync + 'static) -> (EvmProvider, Calls) {
        let (fetch, calls) = provider(move |_, body| answer(body["method"].as_str().unwrap(), &body["params"]));
        let evm = EvmProvider {
            transfers: Client::new(&fetch, 0),
            rpc: Client::new(&fetch, 0),
            url_template: "https://{slug}.test/v2".into(),
            key: Some("SECRET".into()),
            cache: None,
        };
        (evm, calls)
    }

    fn result(result: Value) -> Option<Reply> {
        reply(200, &json!({ "jsonrpc": "2.0", "id": 1, "result": result }).to_string())
    }

    fn holding(token: &str, symbol: &str, name: &str, decimals: i32, amount_raw: &str) -> Holding {
        let [token, symbol, name, amount_raw] = [token, symbol, name, amount_raw].map(String::from);
        Holding { token, symbol, name, decimals, amount_raw, logo: None }
    }

    fn eth() -> Holding {
        holding("native", "ETH", "Ethereum", 18, "100000000000000000")
    }

    fn usdc() -> Holding {
        let logo = Some("https://static.alchemyapi.io/images/assets/3408.png".into());
        Holding { logo, ..holding(USDC, "USDC", "USD Coin", 6, "1000000") }
    }

    fn row(page: &str, index: usize) -> Value {
        read_json(page).unwrap()["result"]["transfers"][index].clone()
    }

    /// The one row with some fields replaced, as the wallet's ledger reads it.
    fn read(mut row: Value, changes: &[(&str, Value)]) -> Vec<ChainTransfer> {
        for (at, value) in changes {
            *row.pointer_mut(at).unwrap() = value.clone();
        }
        ledger(&[row], WALLET, Chain::Ethereum, &HashMap::new()).unwrap()
    }

    fn cursor(head: &str, sent: &str, received: &str) -> String {
        format!(r#"{{"head":"{head}","out":"{sent}","in":"{received}"}}"#)
    }

    #[tokio::test]
    async fn holdings_are_eth_and_the_tokens_with_a_balance() {
        let (evm, calls) = evm(|method, _| match method {
            "eth_getBalance" => reply(200, BALANCE),
            "alchemy_getTokenBalances" => reply(200, BALANCES),
            _ => reply(200, METADATA),
        });
        assert_eq!(evm.holdings(WALLET, Chain::Ethereum).await.unwrap(), [eth(), usdc()]);
        let sent: Vec<(Value, Value)> =
            bodies(&calls).iter().map(|body| (body["method"].clone(), body["params"].clone())).collect();
        assert_eq!(
            sent,
            [
                (json!("eth_getBalance"), json!([WALLET, "latest"])),
                (json!("alchemy_getTokenBalances"), json!([WALLET, "erc20", { "maxCount": 100 }])),
                (json!("alchemy_getTokenMetadata"), json!([USDC])),
            ]
        );
        assert_eq!(calls.lock().unwrap()[0].0, "https://eth-mainnet.test/v2/SECRET");
    }

    #[tokio::test]
    async fn holdings_follow_the_page_key_and_leave_out_unusable_tokens() {
        let (evm, calls) = evm(|method, params| match (method, params[0].as_str().unwrap()) {
            ("eth_getBalance", _) => result(json!("0x0")),
            ("alchemy_getTokenBalances", _) if params[2]["pageKey"].is_null() => result(json!({
                "pageKey": "next", "tokenBalances": [
                    { "contractAddress": LINK.to_uppercase().replace("0X", "0x"), "tokenBalance": "0x20000000000001" },
                    { "contractAddress": DAI, "tokenBalance": "0x01" },
                    { "contractAddress": OTHER, "tokenBalance": "0x01" },
                ]
            })),
            ("alchemy_getTokenBalances", _) => result(json!({ "tokenBalances": [
                { "contractAddress": USDC, "tokenBalance": "0x0f4240" }, { "contractAddress": WALLET, "tokenBalance": "0x" },
            ] })),
            (_, LINK) => result(json!({ "name": "Chain\0Link", "symbol": "LI\0NK", "decimals": 18, "logo": null })),
            // No decimals, and a contract Alchemy refuses.
            (_, DAI) => result(json!({ "name": "Spam", "symbol": "SPAM", "decimals": null })),
            (_, OTHER) => reply(200, r#"{"error":{"message":"Contract not supported"}}"#),
            _ => reply(200, METADATA),
        });
        let link = holding(LINK, "LINK", "ChainLink", 18, "9007199254740993");
        assert_eq!(evm.holdings(WALLET, Chain::Ethereum).await.unwrap(), [link, usdc()]);
        assert_eq!(bodies(&calls)[2]["params"][2], json!({ "maxCount": 100, "pageKey": "next" }));
    }

    #[tokio::test]
    async fn a_failed_or_unreadable_reply_is_a_provider_error() {
        let answers: [fn(&str) -> Option<Reply>; 4] = [
            |_| result(json!({ "value": 1 })),
            |method| if method == "eth_getBalance" { reply(200, BALANCE) } else { result(json!({})) },
            |method| match method {
                "eth_getBalance" => reply(200, BALANCE),
                "alchemy_getTokenBalances" => reply(200, BALANCES),
                _ => reply(401, "denied"),
            },
            |method| match method {
                "eth_getBalance" => reply(200, BALANCE),
                _ => result(json!({ "tokenBalances": [{ "contractAddress": USDC, "tokenBalance": "12" }] })),
            },
        ];
        for answer in answers {
            let (evm, _) = evm(move |method, _| answer(method));
            assert!(matches!(evm.holdings(WALLET, Chain::Ethereum).await, Err(CryptoError::Provider(_))));
        }
        let mut broken = read_json(TO).unwrap()["result"].clone();
        broken["transfers"][1]["hash"] = json!(null);
        for unreadable in [json!({ "pageKey": null }), broken] {
            let (evm, _) = evm(
                move |method, _| {
                    if method == "eth_blockNumber" { reply(200, HEAD) } else { result(unreadable.clone()) }
                },
            );
            assert!(matches!(evm.history_page(WALLET, Chain::Ethereum, None).await, Err(CryptoError::Provider(_))));
        }
        let (evm, _) = evm(|_, _| None);
        let error = evm.holdings(WALLET, Chain::Solana).await.unwrap_err();
        assert_eq!(error.to_string(), "Solana isn’t an Ethereum-style chain.");
    }

    #[test]
    fn a_ledger_reads_what_came_and_went() {
        let shown = |t: &ChainTransfer| {
            (t.token.clone(), t.symbol.clone(), t.decimals, t.direction, t.amount_raw.clone(), iso(t.at))
        };
        let at = || "2026-08-06T12:34:56.000Z".to_string();
        let native = |direction, amount: &str| ("native".into(), "ETH".into(), 18, direction, amount.into(), at());
        let incoming = read(row(TO, 0), &[]);
        assert_eq!(shown(&incoming[0]), (USDC.into(), "USDC".into(), 6, Direction::In, "25000000".into(), at()));
        assert_eq!(incoming[0].tx_id, format!("0x{}", "d".repeat(64)));
        assert_eq!(incoming[0].seq, format!("0x{}:log:2", "d".repeat(64)));
        assert_eq!(shown(&read(row(FROM_1, 0), &[])[0]), native(Direction::Out, "500000000000000000"));
        assert_eq!(shown(&read(row(TO, 1), &[])[0]), native(Direction::In, "1000000000000000000"));
        let big = read(row(FROM_1, 1), &[("/rawContract/value", json!("0x20000000000001"))]);
        assert_eq!(big[0].amount_raw, "9007199254740993");
        assert_eq!(read(row(TO, 0), &[("/asset", json!("SP\0AM"))])[0].symbol, "SPAM");
    }

    #[test]
    fn a_ledger_skips_what_does_not_count() {
        let zero = [("/rawContract/value", json!("0x0"))];
        let own = [("/to", json!(WALLET.to_uppercase().replace("0X", "0x")))];
        let others = [("/from", json!(OTHER)), ("/to", json!(LINK))];
        let untimed = [("/metadata", json!({}))];
        let odd_time = [("/metadata/blockTimestamp", json!("yesterday"))];
        let nft = [("/category", json!("erc721"))];
        for changes in [&zero[..], &own, &others, &untimed, &odd_time, &nft] {
            assert_eq!(read(row(FROM_1, 0), changes), [], "{changes:?}");
        }
        let broken = json!({ "category": "external", "from": WALLET, "rawContract": { "value": "12" },
            "metadata": { "blockTimestamp": "2026-08-06T12:34:56Z" } });
        assert!(ledger(&[broken], WALLET, Chain::Ethereum, &HashMap::new()).is_err());
    }

    #[test]
    fn unknown_decimals_come_from_the_contract() {
        let known = HashMap::from([(USDC.to_string(), 6)]);
        for decimal in [json!(null), json!("0x100"), json!(format!("0x{}", "f".repeat(40))), json!("spam"), json!("0x")]
        {
            let mut bare = row(TO, 0);
            bare["rawContract"]["decimal"] = decimal;
            assert_eq!(read(bare.clone(), &[]), []);
            assert_eq!(ledger(&[bare], WALLET, Chain::Ethereum, &known).unwrap()[0].decimals, 6);
        }
        assert_eq!(read(row(TO, 0), &[("/rawContract/decimal", json!("0xff"))])[0].decimals, 255);
    }

    #[tokio::test]
    async fn history_walks_what_was_sent_then_what_came() {
        let (evm, calls) = evm(|method, params| match method {
            "eth_blockNumber" => reply(200, HEAD),
            _ if params[0]["toAddress"].is_string() => reply(200, TO),
            _ => reply(200, if params[0]["fromBlock"] == "0x0" { FROM_1 } else { FROM_2 }),
        });
        let next = async |at: &str| evm.history_page(WALLET, Chain::Ethereum, Some(at)).await.unwrap();
        let first = evm.history_page(WALLET, Chain::Ethereum, None).await.unwrap();
        assert_eq!((first.done, first.transfers.len()), (false, 2));
        let at = first.cursor.unwrap();
        assert_eq!(at, cursor("0x1000000", "0x200", "0x0"));
        // The block the first page ended on comes again; storing drops it as a duplicate.
        let second = next(&at).await;
        assert_eq!((second.done, &second.transfers[0]), (false, &first.transfers[1]));
        let at = second.cursor.unwrap();
        assert_eq!(at, cursor("0x1000000", "0x1000001", "0x0"));
        let third = next(&at).await;
        assert_eq!((third.done, third.transfers.len()), (true, 2));
        let at = third.cursor.unwrap();
        assert_eq!(at, cursor("0x1000000", "0x1000001", "0x1000001"));
        assert_eq!(next(&at).await, HistoryPage { transfers: vec![], cursor: Some(at), done: true });

        let sent = bodies(&calls);
        let methods: Vec<&str> = sent.iter().map(|body| body["method"].as_str().unwrap()).collect();
        let transfers = "alchemy_getAssetTransfers";
        assert_eq!(methods, ["eth_blockNumber", transfers, transfers, transfers, "eth_blockNumber"]);
        let asked = json!([{
            "fromBlock": "0x200", "toBlock": "0x1000000", "fromAddress": WALLET,
            "category": ["external", "internal", "erc20"], "excludeZeroValue": true, "withMetadata": true,
            "order": "asc", "maxCount": "0x3e8",
        }]);
        assert_eq!(sent[2]["params"], asked);
        assert_eq!(sent[3]["params"][0]["toAddress"], WALLET);
    }

    #[tokio::test]
    async fn a_new_head_starts_a_new_run_after_the_last_one() {
        let (evm, calls) = evm(|method, _| match method {
            "eth_blockNumber" => result(json!("0x1000010")),
            _ => result(json!({ "transfers": [] })),
        });
        let at = cursor("0x1000000", "0x1000001", "0x1000001");
        let page = evm.history_page(WALLET, Chain::Ethereum, Some(&at)).await.unwrap();
        assert_eq!(page.cursor.unwrap(), cursor("0x1000010", "0x1000011", "0x1000001"));
        assert!(!page.done);
        assert_eq!(bodies(&calls)[1]["params"][0]["fromBlock"], "0x1000001");
    }

    #[tokio::test]
    async fn history_asks_for_missing_decimals_once_per_contract() {
        let (evm, calls) = evm(|method, _| {
            let mut bare = row(TO, 0);
            bare["rawContract"]["decimal"] = json!(null);
            if method == "alchemy_getTokenMetadata" {
                return reply(200, METADATA);
            }
            result(json!({ "transfers": [bare, bare] }))
        });
        let at = cursor("0x10", "0x11", "0x0");
        let page = evm.history_page(WALLET, Chain::Ethereum, Some(&at)).await.unwrap();
        assert_eq!(page.transfers.iter().map(|t| t.decimals).collect::<Vec<_>>(), [6, 6]);
        assert_eq!(bodies(&calls).len(), 2);
    }

    #[tokio::test]
    async fn history_refuses_a_position_it_cannot_move_from() {
        let (evm, calls) = evm(|method, _| {
            let mut stuck = read_json(FROM_1).unwrap();
            stuck["result"]["transfers"][1]["blockNum"] = json!("0x0");
            if method == "eth_blockNumber" { reply(200, HEAD) } else { reply(200, &stuck.to_string()) }
        });
        for bad in ["page:1", r#"{"head":"0x1"}"#, r#"{"head":"0x1","out":"x","in":"0x0"}"#, "null"] {
            let page = evm.history_page(WALLET, Chain::Ethereum, Some(bad)).await;
            assert!(matches!(page, Err(CryptoError::Provider(_))), "{bad}");
        }
        assert!(bodies(&calls).is_empty());
        let page = evm.history_page(WALLET, Chain::Ethereum, None).await;
        assert!(matches!(page, Err(CryptoError::Provider(_))));
    }

    #[tokio::test]
    async fn without_a_key_it_says_which_one_and_calls_nobody() {
        let (mut evm, calls) = evm(|_, _| None);
        evm.key = None;
        let holdings = evm.holdings(WALLET, Chain::Ethereum).await.unwrap_err();
        let history = evm.history_page(WALLET, Chain::Ethereum, Some("odd")).await.unwrap_err();
        for error in [holdings, history] {
            assert!(matches!(error, CryptoError::MissingKey(MISSING_KEY)));
        }
        assert!(bodies(&calls).is_empty());
    }
}
