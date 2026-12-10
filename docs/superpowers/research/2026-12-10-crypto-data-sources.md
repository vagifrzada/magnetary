# Crypto data sources for read-only wallets (research, 2026-12-10)

Method: Context7 (Helius, Alchemy, DefiLlama, Solana) plus the official docs' raw `.md` pages fetched on 2026-12-09/10, plus live keyless calls to DefiLlama. No account was created, no API key (including the public `docs-demo` key shown in Alchemy's examples) was used, no wallet data was sent anywhere. Anything marked **UNVERIFIED** could not be confirmed without a key or from current docs; treat it as a spike item for the builder.

## Recommendation

1. **Solana holdings:** Helius DAS `searchAssets` (`tokenType: 'fungible'`, `showNativeBalance`) = 10 credits per wallet; one call returns SOL, SPL and Token-2022 balances with decimals, symbol and (top-10k tokens only) a price.
2. **Solana history:** Helius `getTransactionsForAddress` (full, `jsonParsed`, `sortOrder: 'asc'`, `tokenAccounts: 'balanceChanged'`, 10 credits per 100 txs); derive transfers, fee and fee payer from `meta` balance deltas. Fallback if it is gated on Free: `getSignaturesForAddress` + batched `getTransaction` (1 credit each). Plan gating on Free is **UNVERIFIED** (docs silent, marketing says every plan).
3. **EVM holdings:** Alchemy `eth_getBalance` (20 CU) + `alchemy_getTokenBalances` (20 CU) + cached `alchemy_getTokenMetadata` (10 CU per new token); do not use the Portfolio API (360 CU, Free availability **UNVERIFIED**). Prices come from DefiLlama, not Alchemy.
4. **EVM history + gas:** Alchemy `alchemy_getAssetTransfers` (120 CU/call; two streams per wallet: `fromAddress` and `toAddress`; `withMetadata: true` for timestamps) plus `eth_getTransactionReceipt` (20 CU) for every tx the wallet sent: fee = `gasUsed * effectiveGasPrice` (+ `l1Fee` on Base/OP Mainnet). Cross-check the count of sent txs with `eth_getTransactionCount` (nonce).
5. **Prices:** DefiLlama `coins.llama.fi` (keyless): `/prices/current`, `/batchHistorical`; ids `coingecko:<id>` for natives, `<chain>:<0xcontract>` / `solana:<mint>` for tokens; unknown tokens are silently omitted, so the app needs a "price unknown" state. Free host caps URLs at 9000 chars.
6. **Free-tier budget (5 wallets, sync every 6 h, 7 chains each):** EVM about 1.2M CU/month of 30M (4%); Solana about 12k credits/month of 1M (1.2%); backfill of a few thousand transfers about 0.1M CU and under 3k Helius credits (one-off).
7. **Rate limits to respect:** Alchemy Free 300 CU/s (one 120-CU call about every 0.5 s, token bucket 3,000 CU per 10 s); Helius Free 10 RPC req/s, 2 req/s for DAS and Wallet API; DefiLlama free is "standard" (30 rapid calls were fine, no number published).
8. **Chains to support:** Solana; Ethereum, Base, Arbitrum One, OP Mainnet, Polygon PoS, BNB Smart Chain; Avalanche C-Chain as optional (Alchemy token/transfer support there is **UNVERIFIED**).
9. **Known holes on the free tier:** no internal (contract-sent) native transfers on Arbitrum and OP Mainnet (Alchemy) so native balance can drift (reconcile against `eth_getBalance`); BNB/Avalanche transfers carry no block timestamp (needs `eth_getBlockByNumber`); failed-tx gas capture via `getAssetTransfers` is **UNVERIFIED**.
10. **Optional second source:** Etherscan V2 (free key, 3 req/s, 100k/day) only covers Ethereum, Polygon and Arbitrum on Free (Base, OP, BSC, Avalanche are paid-only now) but gives `gasUsed`, `gasPrice`, failed txs and internal txs in one paged call; add it only if the Alchemy holes above matter.

---

## 1. Helius (Solana)

### 1.0 Plan, credits, rate limits

- Free plan: **1M credits/month**, **10 RPC req/s**, **2 req/s for "DAS & Enhanced APIs"** (the Wallet API shares the same 2 req/s bucket), getProgramAccounts 5/s, sendTransaction 1/s. Archival data "Yes" on Free. Sources: https://www.helius.dev/docs/billing/rate-limits.md , https://www.helius.dev/pricing , https://www.helius.dev/docs/billing/plans.md
- Credit cost per call (https://www.helius.dev/docs/billing/credits.md):

| Call | Credits |
|---|---|
| Standard RPC (e.g. `getBalance`, `getTokenAccountsByOwner`) | 1 |
| `getTransaction`, `getSignaturesForAddress` (historical) | 1 each |
| DAS (`getAssetsByOwner`, `searchAssets`, all DAS) | 10 |
| `getTransactionsForAddress` | 10 per 100 txs returned (full), rounded up, min 10; signatures-only = 10 flat; failed responses free |
| `getTransfersByAddress` | 10, **Developer plan or higher only** (Free gets an error) |
| Wallet API (all endpoints) | 100 |
| Enhanced Transactions (legacy) | 100 |
| Parsed Events | 10 |

- Behaviour when credits run out on Free: **UNVERIFIED** (the plans page only says Autoscaling is on by default for Business and Professional). Plan the app to survive HTTP 429.
- Batch limits: `getTransaction` 100 items per batch; `getTransactionsForAddress` no batching (one address per request). https://www.helius.dev/docs/billing/rate-limits.md

### 1a. Current holdings (SOL + SPL + Token-2022)

Candidates compared:

| Option | Credits | Gives symbol/decimals | Gives price | Verdict |
|---|---|---|---|---|
| DAS `searchAssets` with `tokenType:'fungible'` + `options.showNativeBalance` | 10 | yes | yes (top 10k tokens) | **cheapest complete** |
| DAS `getAssetsByOwner` with `showFungible` + `showNativeBalance` | 10 | yes | yes | same cost, but also returns NFTs/cNFTs (bigger payload) |
| RPC `getBalance` + `getTokenAccountsByOwner` x2 (Token + Token-2022 program) `jsonParsed` | 3 | no (mint + decimals only) | no | cheapest raw, but needs a metadata source anyway |
| Wallet API `GET /v1/wallet/{wallet}/balances` | 100 | yes | yes | 10x the cost; page limit 100 |

Recommended request (POST `https://mainnet.helius-rpc.com/?api-key=<KEY>`):

```json
{ "jsonrpc": "2.0", "id": "1", "method": "searchAssets",
  "params": { "ownerAddress": "<wallet>", "tokenType": "fungible", "page": 1, "limit": 1000,
              "options": { "showNativeBalance": true } } }
```

- Required: `ownerAddress`, `tokenType` (`fungible | nonFungible | regularNft | compressedNft | all`). Optional: `page` (1-based), `limit` (docs: up to 1000 for `getAssetsByOwner`; `searchAssets` limit max not stated), `before`/`after` cursors, `sortBy`, `options.showZeroBalance` (default false, so empty token accounts are hidden), `options.showGrandTotal`. https://www.helius.dev/docs/api-reference/das/searchassets.md , https://www.helius.dev/docs/api-reference/das/getassetsbyowner.md
- Response fields to use (trimmed; **assembled from the docs' schema and example, not a live call, since no key**): https://www.helius.dev/docs/das/fungible-token-extension.md , https://www.helius.dev/docs/api-reference/das/searchassets.md

```jsonc
{ "result": {
    "total": 12, "limit": 1000, "page": 1,
    "items": [ {
      "id": "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",        // mint
      "interface": "FungibleToken",
      "content": { "metadata": { "name": "Jito Staked SOL", "symbol": "JitoSOL" } },
      "token_info": {
        "symbol": "JitoSOL",
        "balance": 35688813508,                                    // raw integer, divide by 10**decimals
        "decimals": 9,
        "token_program": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",  // Token-2022 id for Token-2022 mints
        "associated_token_address": "H7iLu4DPFpzEx1AGN8BCN7Qg966YFndt781p6ukhgki9",
        "price_info": { "price_per_token": 56.47943, "total_price": 2015.68, "currency": "USDC" }  // absent for unpriced tokens
      } } ],
    "nativeBalance": { "lamports": 1500000000, "price_per_sol": 145.3, "total_price": 217.9 }
} }
```

- Pagination: `page` until `items.length < limit` (or compare with `total`). Cost 10 credits per page.
- Gotchas:
  - **Option key is inconsistent in the docs**: the API reference uses `options.showNativeBalance`; the portfolio-tracker quickstart sample uses `displayOptions: { showFungible, showNativeBalance }` (https://www.helius.dev/docs/quickstart/portfolio-tracker.md). **UNVERIFIED which one the server honours**; the first integration test must assert `nativeBalance` is present, and fall back to `getBalance` (1 credit) when it is missing.
  - `price_info` only exists for the top 10k tokens by 24h volume; others come back without it (https://www.helius.dev/docs/das/fungible-token-extension.md). We price with DefiLlama anyway and treat DAS price as a hint.
  - Token-2022 tokens are included; mints with the transfer-fee extension carry `mint_extensions.transfer_fee_config`.
  - Wrapped SOL (mint `So11111111111111111111111111111111111111112`) shows as a token separate from `nativeBalance`.
  - `token_info.balance` is a JSON number; values above 2^53 lose precision when parsed with `JSON.parse`. Use a reviver or parse as string for supply-heavy tokens (the app only needs the wallet's own balance, rarely above 2^53 in raw units, but a 9-decimal meme token with 1e9 supply can reach 1e18).

### 1b. Full transfer history (fee, fee payer, timestamp, mint)

Options, ranked for Free tier:

| Option | Credits | Order | Page max | Free plan | Notes |
|---|---|---|---|---|---|
| **A. `getTransactionsForAddress` (full)** | 10 / 100 txs | asc or desc | 1000 (docs) | not gated in the docs; **UNVERIFIED** | raw `meta`, exact integers, includes ATA activity with `tokenAccounts` |
| B. Wallet API `/v1/wallet/{w}/history` | 100 / call (<=100 txs) | newest first only | 100 | **Available** (https://www.helius.dev/docs/wallet-api/overview.md) | ready-made net `balanceChanges`, but floats only, no raw amounts |
| C. Wallet API `/v1/wallet/{w}/transfers` | 100 / call | newest first | 100 (default 50) | Available | `direction`, `counterparty`, `mint`, `symbol`, `amount`, `amountRaw`; **no fee, no fee payer** |
| D. `getSignaturesForAddress` + `getTransaction` | 1 + 1 per tx | newest first | 1000 sigs; 100 txs per batch | Yes | standard RPC, 10 req/s; skips associated token accounts |
| E. Enhanced Transactions `/v0/addresses/{a}/transactions` | 100 / call | asc or desc | 100 | not stated | **legacy, maintenance mode**; current docs show no response schema; avoid |
| F. `getTransfersByAddress` | 10 / call | asc or desc | 100 | **No (Developer+)** | cleanest parsed transfers, not free |

**Recommended: A.** Source: https://www.helius.dev/docs/rpc/gettransactionsforaddress.md and https://www.helius.dev/docs/api-reference/rpc/http/gettransactionsforaddress.md

```json
{ "jsonrpc": "2.0", "id": 1, "method": "getTransactionsForAddress",
  "params": [ "<wallet>", {
    "transactionDetails": "full", "encoding": "jsonParsed", "maxSupportedTransactionVersion": 1,
    "sortOrder": "asc", "limit": 100,
    "filters": { "status": "any", "tokenAccounts": "balanceChanged" } } ] }
```

- Required: address. Defaults: `transactionDetails: 'signatures'`, `sortOrder: 'desc'`, `limit: 1000`, `commitment: 'finalized'`. `limit` max 1000 for both modes per the current reference (the 2025 launch blog said 100 for full; use 100 until a live call proves more). Filters: `slot` / `blockTime` (`gte gt lte lt`, `eq` for time), `signature`, `status` (`succeeded | failed | any`), `tokenAccounts` (`none | balanceChanged | all`), `tokenTransfer` (`with`, `direction`, `mint`, `amount`). No batching.
- Pagination: response `result.paginationToken` (`"slot:position"`, opaque), pass back as `paginationToken`; `null` means done. Persist it for resumable backfill. For incremental sync use `filters.slot.gt = <last synced slot>` or `filters.blockTime.gt`.
- History depth: Mainnet **unlimited**, devnet 2 weeks (same page). Free plan lists archival data as included (https://www.helius.dev/pricing).
- Response (full mode, trimmed from the docs):

```jsonc
{ "result": { "data": [ {
    "slot": 315073428, "transactionIndex": 42, "blockTime": 1736159420,       // blockTime = unix seconds, may be null
    "transaction": { "signatures": ["5h6x..."],
                     "message": { "accountKeys": [ { "pubkey": "<feePayer>", "signer": true, "writable": true }, "..." ] } },
    "meta": { "err": null, "fee": 5000,                                       // lamports, always charged to accountKeys[0]
              "preBalances": [1000000, 2000000], "postBalances": [999995000, 2000000],
              "preTokenBalances":  [ { "accountIndex": 1, "mint": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "owner": "<wallet>",
                                        "programId": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
                                        "uiTokenAmount": { "amount": "1500000", "decimals": 6, "uiAmountString": "1.5" } } ],
              "postTokenBalances": [ { "accountIndex": 1, "mint": "EPjF...", "owner": "<wallet>", "uiTokenAmount": { "amount": "500000", "decimals": 6 } } ] } } ],
    "paginationToken": "315073429:5" } }
```

- How to derive the ledger (our design suggestion, standard Solana semantics): fee payer = `accountKeys[0].pubkey`; wallet pays the fee only if it is the fee payer (then add `meta.fee` lamports as gas, success or failure, `meta.err` non-null still costs the fee). Native delta = `postBalances[i] - preBalances[i]` for the wallet's account index (this includes the fee, rent and wSOL movements; add the fee back to separate "transfer" from "gas"). Token delta = for each `(mint)` sum `postTokenBalances.amount - preTokenBalances.amount` over entries whose `owner == wallet`. Mint = `mint` on those entries. Net deltas per (tx, mint) avoid parsing swaps/CPIs and are exact (strings of raw integers).
- Gotchas:
  - `tokenAccounts` default is `none`: **incoming SPL transfers land in the ATA, not the wallet, so you must pass `balanceChanged`** or you miss them. `all` includes spam airdrops. Source: https://www.helius.dev/docs/wallet-api/history.md
  - The `tokenAccounts` filter relies on the token-balance `owner` field, absent before slot 111,491,819 (about Dec 2022); older token activity may be missing, workaround in https://www.helius.dev/docs/rpc/gettransactionsforaddress.md (limitations section).
  - Keep `status: 'any'`; failed txs still cost the wallet a fee.
  - Rate limit bucket for this method is **UNVERIFIED** (rate-limits page lists only "no batch"); assume the 10 req/s RPC bucket and stay at 2-5 req/s.
  - Full mode returns the whole transaction plus metadata (logs, inner instructions), so pages are large; my reason to start at `limit: 100` (payload size not measured, no key).
- Option B detail (fallback that already does balance deltas): `GET https://api.helius.xyz/v1/wallet/{wallet}/history?api-key=<KEY>&limit=100&tokenAccounts=balanceChanged&before=<nextCursor>` returns `{ data: [ { signature, timestamp, slot, fee: 0.000005, feePayer, error, balanceChanges: [ { mint, amount: -0.05, decimals: 9 } ] } ], pagination: { hasMore, nextCursor } }`. SOL mint there is `So11111111111111111111111111111111111111111` (111...1, not the wSOL ...112). `amount` and `fee` are human-readable floats, "no raw amount" for history. 100 credits per 100 txs, i.e. about 3k credits for a 3k-tx backfill. Source: https://www.helius.dev/docs/wallet-api/history.md , https://www.helius.dev/docs/wallet-api/overview.md
- Option D detail (always free, standard): `getSignaturesForAddress` limit 1-1000, `before`/`until` cursors, newest first (https://solana.com/docs/rpc/http/getsignaturesforaddress); `getTransaction` with `{ encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }` (https://solana.com/docs/rpc/http/gettransaction); Helius batches up to 100 `getTransaction` per request. Backfill of 3,000 txs about 3,003 credits and 30 batched requests.

---

## 2. EVM via Alchemy

### 2.0 Plan, CU, throughput, chains

- Free: **30,000,000 CU/month**, **300 CU/s** throughput (account-level, 10-second rolling token bucket, so up to 3,000 CU in any 10 s), 5 apps, full archive data, Transfers API and Token API included; Debug/Trace APIs not on Free. https://www.alchemy.com/docs/reference/pricing-plans , https://www.alchemy.com/docs/reference/throughput . Pricing page: Free = "All mainnets & testnets", "300 CU/s (15 requests per second)". https://www.alchemy.com/pricing
- HTTP 429 on overage (with optional `Retry-After`); retry with backoff. https://www.alchemy.com/docs/reference/throughput
- Per-chain free-tier availability cannot be checked without a dashboard login: Alchemy states Free covers all mainnets; the only documented exception found is opBNB (paid only). **Per-chain Free access for the 7 chains below is UNVERIFIED but each has a public URL pattern and docs.**
- URL pattern: `https://<slug>.g.alchemy.com/v2/<API_KEY>`. Source: network table in https://www.alchemy.com/docs/llms-full.txt (Chains section) and per-chain quickstarts.

| Chain | RPC slug | Portfolio / Transfers-By-Wallet network id |
|---|---|---|
| Ethereum | `eth-mainnet` | `eth-mainnet` |
| Base | `base-mainnet` | `base-mainnet` |
| Arbitrum One | `arb-mainnet` | `arb-mainnet` |
| OP Mainnet | `opt-mainnet` | `opt-mainnet` |
| Polygon PoS | `polygon-mainnet` | **`matic-mainnet`** (differs from the RPC slug) |
| BNB Smart Chain | `bnb-mainnet` (not `bsc-mainnet`) | `bnb-mainnet` |
| Avalanche C-Chain | `avax-mainnet` | `avax-mainnet` |

Others exist (Gnosis, Linea, Scroll, zkSync, Mantle, Celo, Unichain, World Chain, Ink, Berachain, Monad, ...) but are out of scope.

CU table (https://www.alchemy.com/docs/reference/compute-unit-costs):

| Call | CU |
|---|---|
| `eth_getBalance`, `eth_getTransactionReceipt`, `eth_getBlockByNumber`, `eth_getTransactionCount` | 20 |
| `eth_getBlockReceipts` | 20 (throughput 500) |
| `alchemy_getTokenBalances` | 20 |
| `alchemy_getTokenMetadata` | 10 |
| `alchemy_getAssetTransfers` | 120 |
| `alchemy_getTransactionReceipts` (all receipts of a block) | 250 |
| Portfolio `assets/tokens/by-address` | 360 |
| Portfolio `assets/tokens/balances/by-address` | 200 |
| Portfolio `transfers/by-address` | 480 per network |
| Prices API `tokens/by-address` | 40 |

### 2a. Holdings

- Native: `eth_getBalance` (20 CU), hex wei. Standard.
- ERC-20: `alchemy_getTokenBalances` (20 CU). Params: `[address, tokenSpec, {pageKey, maxCount}]`; `tokenSpec` is `"erc20"` (all ERC-20 the address holds, default), `"NATIVE_TOKEN"`, an array of contracts, or deprecated `"DEFAULT_TOKENS"`. `maxCount` default and cap **100**; continue with `pageKey`. Source: https://www.alchemy.com/docs/data/token-api/token-api-endpoints/alchemy-get-token-balances.md

```json
{ "jsonrpc": "2.0", "method": "alchemy_getTokenBalances", "params": ["<wallet>", "erc20", { "maxCount": 100 }], "id": 1 }
// result: { "address": "<wallet>", "pageKey": "...?", "tokenBalances": [ { "contractAddress": "0xa0b8...eb48", "tokenBalance": "0x0000...0f4240" } ] }
```
  `tokenBalance` is a 32-byte hex string (raw units); each item has exactly one of `tokenBalance` or `error`. With `"erc20"` the list includes spam/airdrop tokens; filter to non-zero and to tokens you can price (DefiLlama returns nothing for most spam).
- Metadata: `alchemy_getTokenMetadata([contract])` (10 CU) returns `{ name, symbol, decimals, logo }`. Cache forever per `(chain, contract)`; it is one call per new token. Source: https://www.alchemy.com/docs/data/token-api/token-api-endpoints/alchemy-get-token-metadata.md
- Portfolio API `POST https://api.g.alchemy.com/data/v1/<KEY>/assets/tokens/by-address` does now return balances + metadata + USD prices in one call (`tokenBalance` hex, `tokenMetadata{decimals,logo,name,symbol}`, `tokenPrices[{currency,value,lastUpdatedAt}]`, native token has `tokenAddress: null`) for up to 2 addresses x 5 networks per request, but costs 360 CU, is beta-like with `error.partialErrors` semantics, and **Free availability is UNVERIFIED** (not in the plan feature table). Source: https://www.alchemy.com/docs/data/portfolio-apis/portfolio-api-endpoints/portfolio-api-endpoints/get-tokens-by-address.md . Verdict: per chain the cheap path (20+20 CU + cached metadata) is 40 CU vs 360 CU; use the cheap path.
- Per wallet-chain sync: 40 CU + 10 CU per never-seen token.

### 2b. History: `alchemy_getAssetTransfers`

Source: https://www.alchemy.com/docs/data/transfers-api/transfers-endpoints/alchemy-get-asset-transfers.md and https://www.alchemy.com/docs/reference/transfers-api-quickstart.md . 120 CU per call, batch requests not supported for this API (https://www.alchemy.com/docs/reference/batch-requests.md).

```json
{ "jsonrpc": "2.0", "id": 1, "method": "alchemy_getAssetTransfers",
  "params": [ { "fromBlock": "0x0", "toBlock": "latest", "fromAddress": "<wallet>",
                "category": ["external", "internal", "erc20", "erc721", "erc1155"],
                "excludeZeroValue": false, "withMetadata": true, "order": "asc", "maxCount": "0x3e8" } ] }
```

- Params: `category` (required): `external | internal | erc20 | erc721 | erc1155 | specialnft`; `fromAddress` / `toAddress` (one per call; defaults mean "unset"); `fromBlock` / `toBlock` hex or `latest` / `indexed`; `contractAddresses[]`; `excludeZeroValue` (default true); `order` (`asc` default per the quickstart, `desc`); `withMetadata` (default false); `maxCount` hex string, default `0x3e8` = 1000; `pageKey`.
- **In and out = two queries**: one with `fromAddress: wallet`, one with `toAddress: wallet`; merge and dedupe on `uniqueId` (format `{hash}:external`, `{hash}:log:{logIndex}`, `{hash}:internal:{traceId}`). Supplying both addresses in one call is an AND filter (long-standing behaviour; the current page does not spell it out, **UNVERIFIED**). A self-transfer appears in both streams.
- Pagination: response `pageKey` (empty or absent when done); pass it back with identical params; **page keys expire after 10 minutes**, so persist the last `blockNum` and restart with `fromBlock` instead of persisting the key. Page = up to 1000 transfers. Whether `internal` lowers the page cap: **UNVERIFIED**.
- Response item (trimmed from docs; `value` is a JS number, use `rawContract.value` for exactness):

```jsonc
{ "category": "external", "blockNum": "0xb0eadc",
  "hash": "0x3847...f5ff", "uniqueId": "0x3847...f5ff:external",
  "from": "0xef43...d7c7", "to": "0x5c43...56b1",
  "value": 0.5, "asset": "ETH",
  "rawContract": { "value": "0x6f05b59d3b20000", "address": null, "decimal": "0x12" },   // erc20: address = token contract
  "metadata": { "blockTimestamp": "2026-08-06T12:34:56.000Z" } }                        // only when withMetadata and only on ETH, Base, Polygon, Arbitrum, Optimism
```
  NFT items carry `tokenId`, `erc1155Metadata[{tokenId,value}]`. `asset` is the symbol or `null`; `value` is `null` when decimals are unknown.
- **Category support by chain**: `external`, `erc20`, `erc721`, `erc1155` on every supported network. `internal` only on Ethereum, Polygon PoS, Base, Avalanche and BNB Smart Chain (plus Arc, Robinhood, Elysium, Giwa); **not on Arbitrum or OP Mainnet**. `specialnft` only on Ethereum. (Current spec text; an older cached copy listed fewer chains, so re-check at build time.) Internal transfers with value 0, `delegatecall` ones and miner rewards are never included.
- **`withMetadata` / `blockTimestamp` is available only on Ethereum, Base, Polygon, Arbitrum, Optimism.** For BNB and Avalanche get the timestamp via `eth_getBlockByNumber` (20 CU per distinct block, JSON-RPC batching works for that method).
- Gotcha: a `fromAddress` query with `excludeZeroValue: false` and `external` is how contract calls that sent 0 ETH (approvals, swaps paying only gas) show up; with the default `true` they are skipped and their gas would be missed. Whether **reverted** top-level txs appear is **UNVERIFIED** in the docs. Safety net: for an EOA `eth_getTransactionCount(wallet)` (20 CU) equals the number of txs it ever sent (failed ones included); if distinct `external` txs from the wallet < nonce, some gas-paying txs are missing and the UI should show "gas incomplete" (EIP-7702 / smart accounts break this equality; flag only).
- Cheaper than the Portfolio "Transfers By Wallet (Beta)" (`POST /data/v1/<KEY>/transfers/by-address`, `direction: 'both'`, ISO `fromTimestamp`/`toTimestamp`, `blockTimestamp` on every chain, up to 5 networks) which costs 480 CU per network per call and a page default of 100; keep it only as an alternative for BNB/Avalanche timestamps. Source: https://www.alchemy.com/docs/data/portfolio-apis/portfolio-api-endpoints/portfolio-api-endpoints/get-transfers-by-address.md (Beta; Free availability **UNVERIFIED**).

### 2c. Gas paid by the wallet

`getAssetTransfers` returns **no gas, fee, gasUsed or gasPrice fields** (response schema above). Gas needs the receipt of each tx where `tx.from == wallet` (receipt `from`). Sponsored/4337/relayed txs where the wallet is not the sender cost the wallet no gas.

- Call: `eth_getTransactionReceipt([hash])`, 20 CU. Useful fields: `from`, `gasUsed` (hex), `effectiveGasPrice` (hex wei), `status`, `blockNumber`, `type`. Fee in wei = `gasUsed * effectiveGasPrice`. Use BigInt. (Receipt example with `effectiveGasPrice`: https://www.alchemy.com/docs/data/utility-apis/transactions-receipts-endpoints/alchemy-get-transaction-receipts.md)
- **OP-stack (Base, OP Mainnet)**: receipt additionally has `l1Fee` (hex wei, total L1 data fee) plus `l1GasUsed`, `l1GasPrice`, `l1BaseFeeScalar`, `l1BlobBaseFee`, `l1BlobBaseFeeScalar`. Total fee = `gasUsed * effectiveGasPrice + l1Fee`. Read `l1Fee` directly; do not recompute from `l1GasUsed * l1GasPrice` (Base states `l1GasUsed` is deprecated and does not capture blob gas). After the Isthmus upgrade an extra **operator fee** (`operatorFeeConstant + gasUsed * operatorFeeScalar / 1e6`) can apply; whether it is non-zero on OP Mainnet/Base and exposed in receipts is **UNVERIFIED**. Deposit txs have `l1Fee = 0`. Sources: https://docs.optimism.io/node-operators/reference/op-geth-json-rpc , https://docs.optimism.io/stack/transactions/fees.md , https://docs.base.org/base-chain/specs/upgrades/fjord/exec-engine
- **Arbitrum**: receipt has `gasUsedForL1` (L1 calldata cost expressed in L2 gas, `gasUsedForL1` and `l1BlockNumber` are extra fields). Documentation only implies `gasUsed` already includes it, so fee = `gasUsed * effectiveGasPrice` should be the full fee; this is an inference, not an explicit statement (**UNVERIFIED**; verify once against Arbiscan on a real tx). Sources: https://www.alchemy.com/docs/llms-full.txt (Arbitrum vs Ethereum section), https://docs.arbitrum.io/how-arbitrum-works/deep-dives/gas-and-fees
- Blob (type 3) txs also pay `blobGasUsed * blobGasPrice`; unusual for a personal wallet, ignore unless seen.
- Gas token per chain: ETH (Ethereum, Base, Arbitrum, OP), POL (Polygon), BNB, AVAX.
- **Cheapest way to get gas for many txs:**

| Method | Cost for N sent txs | Verdict |
|---|---|---|
| `eth_getTransactionReceipt` per tx | 20 CU x N | **cheapest**; wallets send few txs per block |
| `eth_getBlockReceipts` per block | 20 CU per block (throughput-CU 500, so about 6 per 10 s on Free) | only wins if one block holds many of the wallet's txs; payload is the whole block |
| `alchemy_getTransactionReceipts` (by block) | 250 CU per block | 12x worse than a single receipt |
| JSON-RPC batch of receipts | same CU, fewer HTTP round trips; limit 1000 per HTTP batch but "less reliable" (https://www.alchemy.com/docs/reference/batch-requests.md) | batch 20-50 per HTTP call |

  3,000 sent txs = 60,000 CU = 0.2% of one month on Free.
- Etherscan alternative for gas in one paged call: see section 4.

---

## 3. DefiLlama prices (keyless, `https://coins.llama.fi`)

Docs: https://api-docs.defillama.com/llms.txt and https://api-docs.defillama.com/llms-free.txt (free hosts never read a key; a 429 or 402 means the endpoint belongs on the paid `pro-api.llama.fi`). All calls below were executed on 2026-12-09 about 20:17-20:25 UTC.

### 3.1 Endpoints

| Endpoint | Params | Notes |
|---|---|---|
| `GET /prices/current/{coins}` | `coins` = comma list of `{chain}:{address}` | cached by the CDN for about 3 minutes (`expires` header) |
| `GET /prices/historical/{timestamp}/{coins}` | unix seconds; optional `searchWidth` | |
| `GET /batchHistorical?coins={json}` | JSON object `{ "<coin>": [ts, ts, ...] }`, URL-encoded | verified 300 timestamps for one coin in a single call (URL 3,983 chars) |
| `GET /chart/{coins}` | `start`, `end`, `span`, `period` (`2d`, `1w`...), optional `searchWidth` | |
| `GET /percentage/{coins}`, `/prices/first/{coins}`, `/block/{chain}/{ts}` | | not needed |

### 3.2 Coin id formats (all verified live)

| Asset | id | Result |
|---|---|---|
| SOL | `coingecko:solana`; also `solana:So11111111111111111111111111111111111111112` (price 61.34, decimals 9) | ok |
| ETH | `coingecko:ethereum`, or `ethereum:0x0000000000000000000000000000000000000000`; same `0x000..0` works for `base:`, `optimism:`, `arbitrum:` (all ETH) | ok |
| POL | `coingecko:polygon-ecosystem-token`, or `polygon:0x000..0` (symbol POL) | ok; **`coingecko:matic-network` returned nothing** |
| BNB | `coingecko:binancecoin`, or `bsc:0x000..0` | ok |
| AVAX | `coingecko:avalanche-2`, or `avax:0x000..0` | ok |
| ERC-20 | `ethereum:0x..`, `base:0x..`, `arbitrum:0x..`, `optimism:0x..`, `polygon:0x..`, `bsc:0x..`, `avax:0x..` | ok (USDC verified on all six); EVM addresses are accepted in checksum or lowercase and echoed back as sent |
| SPL | `solana:<mint>` | ok; **mint is case-sensitive: a lowercased mint returned `{}`** |

Chain prefixes are the DefiLlama names `ethereum, base, arbitrum, optimism, polygon, bsc, avax, solana` (not `bnb`, not `matic`, not `avalanche`).

### 3.3 Live responses (trimmed)

Current (`/prices/current/coingecko:solana,coingecko:ethereum,solana:EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v,ethereum:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48`):

```json
{"coins":{"coingecko:solana":{"price":61.261616000000004,"symbol":"SOL","timestamp":1796847423,"confidence":0.999},
"coingecko:ethereum":{"price":1485.114332,"symbol":"ETH","timestamp":1796847423,"confidence":0.999},
"solana:EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v":{"decimals":6,"symbol":"usdc","price":1,"timestamp":1796847423,"confidence":0.999},
"ethereum:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48":{"decimals":6,"symbol":"USDC","price":1,"timestamp":1796847423,"confidence":0.999}}}
```

Historical (`/prices/historical/1733788800/coingecko:ethereum`):

```json
{"coins":{"coingecko:ethereum":{"symbol":"ETH","price":3717.31,"timestamp":1733788799,"confidence":0.99}}}
```

`/batchHistorical?coins={"coingecko:ethereum":[1733788800,1733875200]}` returns per coin `{ "symbol": "ETH", "prices": [ { "timestamp": 1733788799, "price": 3717.31, "confidence": 0.99 }, { "timestamp": 1733875201, "price": 3627.68, "confidence": 0.99 } ] }`. `/chart/coingecko:ethereum?start=1733788800&span=3&period=1d` returns `{ "symbol": "ETH", "confidence": 0.99, "prices": [ { "timestamp", "price" }, ... ] }` (confidence once per coin, not per point). `timestamp` in the answer is the actual data point (1 s before the one asked), always check it.

### 3.4 `searchWidth`, `confidence`, unknown tokens, limits

- `searchWidth`: not in the official docs any more; behaviour measured live: it is the maximum distance between the requested timestamp and the data point, **default 6 hours** (a point 21,500 s away was returned, 22,000 s away was not), accepts **seconds (`18000`) or duration strings (`5h`, `24h`)**; `searchWidth=3600` made the same lookup return `{}`. Works on `/prices/historical` and `/chart`. Third-party wrappers report the same 6h default. For ROI use `searchWidth=1h` or tighter when you want a fresh quote and accept a null; the default 6h can silently give a stale price.
- `confidence`: 0.99 / 0.999 in all samples (0.99 for a lower-liquidity or BSC USDC quote). Treat `< 0.9` as "low confidence" in the UI (threshold is our choice, not documented). Very old points can come without `confidence` (BTC at 2014-12-19).
- **Unknown token / malformed id / future timestamp / lowercased Solana mint**: HTTP 200 with the key simply **absent** from `coins` (empty `{"coins":{}}` when nothing is found). Never a 404. Code must diff requested ids against returned keys.
- Max size: free host rejects URLs longer than **9,000 chars** with HTTP 414 and `{"error":"URL too long: 9895 chars (max 9000 on this tier)..."}` (15,000 on paid). An EVM id is about 52 chars, so about 170 coins per request; Solana ids about 50; chunk at 100.
- Rate limit: docs say only "Standard" for free vs "Higher" for pro; 30 back-to-back requests all returned 200; no `X-RateLimit` headers. Exact number **UNVERIFIED**. Keep to a few req/s and cache.
- Price is USD only. Pro is $300/month (https://api-docs.defillama.com/llms.txt); not needed.

---

## 4. Alternatives worth knowing

**Etherscan API V2 (multichain, free key).** Best single-call source for EVM gas: `GET https://api.etherscan.io/v2/api?chainid=<id>&module=account&action=txlist|tokentx|txlistinternal&address=<a>&startblock&endblock&page&offset&sort=asc|desc&apikey=<KEY>`. `txlist` gives `timeStamp`, `gasUsed`, `gasPrice`, `isError`, `txreceipt_status`, `value`; `tokentx` gives `tokenSymbol`, `tokenDecimal`, `contractAddress`, `gasUsed`, `gasPrice`; `txlistinternal` gives internal native transfers; failed txs are listed, so gas on reverts is captured (fee = `gasUsed * gasPrice`; I did not verify that `gasPrice` equals the effective price on EIP-1559 chains, **UNVERIFIED**). No L1 data fee for OP-stack. Free tier: 3 calls/s, 100,000 calls/day; **free chains now are Ethereum (1), Polygon (137), Arbitrum One (42161), Linea, Celo, Mantle, Sonic, Unichain, World, Berachain, Monad and others, but Base (8453), OP Mainnet (10), BNB (56), Avalanche (43114), Gnosis are "Paid tier only"** (https://docs.etherscan.io/supported-chains.md , https://docs.etherscan.io/rate-limits.md; live list at `https://api.etherscan.io/v2/chainlist`). The key requires a signup, so it was not tested. Page window (historically `page * offset <= 10000`) is not in the current docs (**UNVERIFIED**); page by `startblock` instead. Compare with Alchemy for gas: Etherscan = 1 call per page of up to offset txs and zero per-tx calls, plus failed txs and Arbitrum internal transfers; Alchemy = 1 receipt per sent tx but covers all 7 chains, needs no second vendor. Worth adding only for Ethereum/Polygon/Arbitrum if the failed-tx or Arbitrum-internal holes matter. Etherscan tax/accounting guide: https://docs.etherscan.io/resources/tax-and-accounting.md

**Moralis.** Wallet history endpoints exist, but the pricing sources conflict: one search snippet quotes a Free plan of 40,000 CU/day, Moralis' own docs reportedly say there is no self-serve free plan (trial on request). Their site blocked automated fetches (Cloudflare 403), so nothing was verified. **UNVERIFIED; not recommended** (CU accounting and a second key for no gain over Alchemy + Etherscan).

**Covalent / GoldRush.** Free tier no longer exists: current pricing is a 14-day trial with 25,000 credits at 4 req/s, then $10/month for 10,000 credits (search snippets of https://goldrush.dev/docs/unified-api/pricing and https://goldrush.dev/pricing.md; their FAQ still mentions an old 100k/month free tier, conflicting). Not suitable for a free self-hosted app.

**Solana public RPC (`https://api.mainnet.solana.com`).** Limits: 100 requests per 10 s per IP, 40 per 10 s per single method, 40 concurrent connections, 40 new connections per 10 s, 100 MB per 30 s; "not intended for production applications", no SLA, may change without notice (https://solana.com/docs/references/clusters). Good enough as an emergency fallback for `getBalance`, `getTokenAccountsByOwner` and a slow `getSignaturesForAddress` + `getTransaction` backfill (about 4 `getTransaction` per second, so 3,000 txs take about 13 minutes). No holdings metadata/prices, no `tokenAccounts` ATA-aware history, and depth of its transaction archive is **UNVERIFIED**. Helius Free is better on every axis for this app.

**Alchemy for Solana** also exists (DAS-style APIs and the Portfolio API list SPL tokens) but Helius gives the Solana-specific `getTransactionsForAddress` and the 1M-credit free tier, so no second vendor is needed.

---

## 5. Free-tier budget worked out (assumptions: 5 wallets, sync every 6 h = 4 per day = 120 per month per wallet-chain)

EVM, worst case = every wallet on 7 chains (35 wallet-chains, 4,200 syncs per month):

| Per sync of one wallet-chain | CU |
|---|---|
| `eth_getBalance` | 20 |
| `alchemy_getTokenBalances` (1 page) | 20 |
| `alchemy_getAssetTransfers` from + to, incremental via `fromBlock` (1 page each) | 240 |
| Total | **280** |

- 4,200 x 280 = **1.18M CU/month** (3.9% of 30M). Extra: new-token metadata (10 CU each, cached forever), receipts for new sent txs (20 CU each, say 30 per wallet-chain per month = 21k CU), BNB/Avalanche block timestamps (20 CU per distinct block). Realistic total: **1.2-1.3M CU/month**.
- One-off backfill, few thousand transfers: transfer pages 5 wallets x 7 chains x 2 directions x about 2 pages x 120 = 16.8k; receipts for about 2,000 sent txs x 20 = 40k; timestamps for BNB/Avalanche about 2,000 x 20 = 40k; nonces 35 x 20; total **about 100k CU (0.3%)**.
- Throughput: 300 CU/s means at most 2 `getAssetTransfers` per second; the 10-second bucket allows bursts of 3,000 CU. Run the chain syncs in a serial queue with about 0.5 s spacing; retry 429 with exponential backoff. Syncing 35 wallet-chains at 280 CU takes under 1 minute per cycle.

Solana, worst case = all 5 wallets on Solana (600 syncs per month):

| Per sync | Credits |
|---|---|
| `searchAssets` (holdings + SOL) | 10 |
| `getTransactionsForAddress` incremental (<=100 new txs) | 10 (min) |
| Total | **20** |

- 600 x 20 = **12,000 credits/month** (1.2% of 1M). Backfill 3,000 txs: 30 pages x 10 = **300 credits** (or about 3,000 with the `getSignaturesForAddress` + `getTransaction` fallback, or about 3,000 with Wallet API history).
- Rate: DAS 2 req/s, RPC 10 req/s; serialise per wallet.

DefiLlama: one `/prices/current` call per sync for all assets of all wallets (about 100 ids per URL), and one `/batchHistorical` per 100-300 timestamps during backfill. Keyless and free.

## 6. UNVERIFIED / spike list for the builder

1. Helius Free access to `getTransactionsForAddress` (docs silent; pricing marketing says archival methods are on every plan; `getTransfersByAddress` is explicitly Developer+). Test with a real free key, keep the `getSignaturesForAddress` + `getTransaction` fallback.
2. Helius DAS option key: `options` (API reference) vs `displayOptions` (portfolio quickstart); and exact `searchAssets` `limit` max.
3. Helius `getTransactionsForAddress` rate-limit bucket and real `limit` max in `full` mode (100 vs 1000).
4. Helius behaviour when 1M credits are exhausted on Free.
5. Alchemy per-chain Free enablement (all 7 chains), Token API / Transfers API support on Avalanche, Portfolio API on Free.
6. Whether `alchemy_getAssetTransfers` returns reverted txs; whether `internal` lowers `maxCount`; both-address AND semantics.
7. Arbitrum total fee = `gasUsed * effectiveGasPrice` (inferred); OP-stack operator fee exposure and value.
8. DefiLlama exact free rate limit; confidence threshold meaning.
9. Etherscan `gasPrice` = effective gas price, and result-window cap.
10. Moralis free plan existence; GoldRush free tier (docs conflict).

## Source index

- Helius: https://www.helius.dev/docs/billing/credits.md , https://www.helius.dev/docs/billing/rate-limits.md , https://www.helius.dev/docs/billing/plans.md , https://www.helius.dev/pricing , https://www.helius.dev/docs/rpc/gettransactionsforaddress.md , https://www.helius.dev/docs/rpc/gettransfersbyaddress.md , https://www.helius.dev/docs/api-reference/das/searchassets.md , https://www.helius.dev/docs/api-reference/das/getassetsbyowner.md , https://www.helius.dev/docs/das/fungible-token-extension.md , https://www.helius.dev/docs/wallet-api/overview.md , https://www.helius.dev/docs/wallet-api/history.md , https://www.helius.dev/docs/wallet-api/transfers.md , https://www.helius.dev/docs/wallet-api/balances.md , https://www.helius.dev/docs/enhanced-transactions/transaction-history.md
- Alchemy: https://www.alchemy.com/docs/reference/pricing-plans , https://www.alchemy.com/docs/reference/compute-unit-costs , https://www.alchemy.com/docs/reference/throughput , https://www.alchemy.com/docs/reference/batch-requests.md , https://www.alchemy.com/docs/reference/transfers-api-quickstart.md , https://www.alchemy.com/docs/data/transfers-api/transfers-endpoints/alchemy-get-asset-transfers.md , https://www.alchemy.com/docs/data/token-api/token-api-endpoints/alchemy-get-token-balances.md , https://www.alchemy.com/docs/data/token-api/token-api-endpoints/alchemy-get-token-metadata.md , https://www.alchemy.com/docs/data/portfolio-apis/portfolio-api-endpoints/portfolio-api-endpoints/get-tokens-by-address.md , https://www.alchemy.com/docs/data/portfolio-apis/portfolio-api-endpoints/portfolio-api-endpoints/get-transfers-by-address.md , https://www.alchemy.com/docs/llms-full.txt , https://www.alchemy.com/pricing
- OP / Arbitrum fee docs: https://docs.optimism.io/stack/transactions/fees.md , https://docs.optimism.io/node-operators/reference/op-geth-json-rpc , https://docs.arbitrum.io/how-arbitrum-works/deep-dives/gas-and-fees
- DefiLlama: https://api-docs.defillama.com/llms.txt , https://api-docs.defillama.com/llms-free.txt , live calls to https://coins.llama.fi
- Etherscan: https://docs.etherscan.io/supported-chains.md , https://docs.etherscan.io/rate-limits.md , https://docs.etherscan.io/api-reference/endpoint/txlist.md
- Solana: https://solana.com/docs/references/clusters , https://solana.com/docs/rpc/http/getsignaturesforaddress , https://solana.com/docs/rpc/http/gettransaction
