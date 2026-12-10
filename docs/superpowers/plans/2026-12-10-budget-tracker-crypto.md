# Crypto Wallets (Plan 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Read-only crypto wallets on the board: the owner adds a public address, the server pulls holdings and full transfer history from the chain, prices them, and shows each wallet's value and ROI in USD or AZN, inside net worth.

**Architecture:** A wallet is an `accounts` row of type `wallet` (so crypto income can be recorded against it) plus a `wallets` row with family and address. Providers (Helius for Solana, Alchemy for EVM) turn chain data into normalized holdings and a per-wallet transfer ledger; DefiLlama prices both. A serial in-process sync queue (6-hourly cron, hourly price refresh, Refresh button) writes the tables; value and ROI are computed at read time from stored rows, so a failed sync never zeroes net worth.

**Tech Stack:** As plan 1 (Express 5, Drizzle 0.45, Postgres 17, React 19, TanStack Query 5, motion, Tailwind 4, Vitest, Playwright). No new dependencies: BigInt for token math, built-in `fetch`.

**Spec:** `docs/superpowers/specs/2026-12-08-budget-tracker-design.md` (sections "Accounts", "Transactions" crypto ↔ bank, "Crypto section", "Net worth", "Screens" 4). **Research:** `docs/superpowers/research/2026-12-10-crypto-data-sources.md` holds the verified endpoints, request bodies, response shapes, costs and rate limits — every provider task reads its section.

## Global Constraints

- Everything in plan 1's Global Constraints still holds (TypeScript, single quotes, user-facing copy with the typographic apostrophe ’, integer minor units for money, `APP_TZ`, palette, sentence case, reduced motion, local commits with no AI-attribution trailers, no `.env` ever created or committed).
- The app never asks for, accepts, stores or logs a private key or seed phrase. Only public addresses.
- Token amounts are raw integer strings (`numeric(78,0)`, Drizzle `mode: 'string'`) plus `decimals`; all token math is BigInt. USD values are integer cents (`*_usd_minor`), rounded half away from zero. A JSON number above 2^53 from a provider is parsed as a string, never through `Number`.
- Chains: `solana` and `ethereum` only (display names Solana, Ethereum), the two the owner holds on (decided 2026-12-11). Alchemy slug `eth-mainnet`; DefiLlama prefixes `ethereum solana`. The model stays per chain (`EVM_CHAINS`, `wallet_chains`), so another EVM chain later means adding it to `EVM_CHAINS`, `CHAIN_NAMES`, `NATIVE_SYMBOL`, `ALCHEMY_SLUG` and the price prefixes, a chain picker in the add wallet sheet, and `wallet_chains` rows for existing EVM wallets. The research file has the slugs, prefixes and each chain's free-tier gaps (no internal transfers on Arbitrum and OP Mainnet, no block timestamps on BNB Chain).
- Keys come from env: `HELIUS_API_KEY`, `ALCHEMY_API_KEY` (both optional; a missing key only disables syncing that family). Base URLs are overridable for tests and e2e: `HELIUS_RPC_URL` (default `https://mainnet.helius-rpc.com`), `ALCHEMY_URL_TEMPLATE` (default `https://{slug}.g.alchemy.com/v2`), `LLAMA_URL` (default `https://coins.llama.fi`). Keys never appear in logs or error messages.
- Rate limits (stay well under the free tiers): Helius DAS ≥ 600 ms between calls and RPC ≥ 150 ms; Alchemy `alchemy_getAssetTransfers` ≥ 450 ms and other calls ≥ 100 ms; DefiLlama ≥ 300 ms; on HTTP 429 back off exponentially (honour `Retry-After`), at most 5 tries. Syncs run one at a time.
- Tests never call a live API: provider and price clients are tested against fixtures in `server/test/fixtures/crypto/` through an injected `fetch`. DefiLlama fixtures are recorded live (keyless); Helius and Alchemy fixtures are built from the documented shapes in the research file until the owner records real ones with the probe script (Task 6).
- Wallet activity never counts toward spending, limits or left to spend (spec). Money moved between crypto and bank stays the plan 1 From/To crypto moves.
- **ROI (approved by the owner on 2026-12-11; the spec now says the same):** per wallet, `in` = Σ USD value of tokens arriving (priced at arrival), `net_in = in − Σ USD value of tokens leaving` (priced at departure), `ROI $ = current value − net_in`, `ROI % = ROI $ / in` (null when `in` is 0). Gas is **not** an outflow: it already lowers the wallet's balance and so its value, and counting it as "out" would raise ROI by the gas paid. Transfers between two tracked wallets **count** as out of one and in to the other at the same price: neither wallet's ROI $ changes from the move, and a wallet funded from another tracked wallet gets a real cost basis instead of `in = 0`. Transfers of a token hidden by hand and transfers with no price at the time are left out.

**Step conventions:** as plan 1: "Steps 2–4" means run the task's test file with `npm test -w <package> -- <file>` and expect FAIL, implement what the Interfaces block describes, run again and expect PASS. Commits are `git add -A && git commit -m '<message>'`. A schema change means `npm run db:generate -w server` in the same task.

## Review Focus

1. **A seed phrase or private key pasted into the address field** (12/24 words, 64 hex chars with or without `0x`, an 87–88-char base58 Solana secret, or a JSON array of 64 numbers) is refused in the browser before any request, the field is cleared and the owner is told to paste the public address; the server rejects the same inputs with 400 `looks_like_secret` without echoing or logging them. Pinned in Task 1 (`looksLikeSecret` cases), Task 2 (route) and Task 7 (sheet).
2. **A provider failure, HTTP 429, missing key or server restart in the middle of a backfill** leaves the wallet's last value and ROI in net worth, shows the error or "Loading history…", and the next run resumes from the stored cursor without duplicate transfers. Pinned in Task 6 (`resumes after an interrupted page`, `keeps the last value when a sync fails`).
3. **A spam airdrop** (no DefiLlama price, or confidence below 0.9) is hidden and left out of value and ROI; a token hidden or shown by hand stays that way across syncs and on every wallet on that chain. Pinned in Task 1 (`isTokenVisible`), Task 3 (low confidence) and Task 2 (visibility endpoint).
4. **Huge raw amounts** (18 decimals, raw values above 2^53) and tiny prices keep exact value: `usdMinorOf('1000000000000000000000', 9, 3e-9)` is `300000`. Pinned in Task 3 and in each provider's parser test (Tasks 4 and 5).
5. **Moving coins between two tracked wallets, and paying gas,** never shows up as a gain: the move leaves both wallets' ROI $ unchanged apart from the sender's gas, which shows as a small loss through the lower balance. Pinned in Task 2 (`roiOf` cases) and Task 4 (the fee is split out of the Solana native delta).

---

## File Structure

```
shared/src/crypto.ts                 chains, names, address/secret helpers, visibility rule
shared/src/{schemas,types,index}.ts  wallet contracts and views (extended)
server/src/db/schema.ts              account_type 'wallet' + wallets, wallet_chains, wallet_tokens,
                                     wallet_transfers, token_meta, token_modes
server/drizzle/0002_*.sql            generated migration
server/src/config.ts                 crypto keys and base URLs
server/src/crypto/http.ts            createLimiter, fetchJson (pacing, 429 retry, key-safe errors)
server/src/crypto/types.ts           Holding, ChainTransfer, HistoryPage, ChainProvider
server/src/crypto/units.ts           rawToDecimal, usdMinorOf
server/src/crypto/prices.ts          DefiLlama client, priceId
server/src/crypto/solana.ts          Helius provider
server/src/crypto/evm.ts             Alchemy provider
server/src/crypto/sync.ts            per-wallet sync, queue, price refresh
server/src/wallets/{routes,service,roi}.ts   API, read model, ROI
server/scripts/crypto-probe.ts       live check + fixture recorder (owner)
server/scripts/crypto-stub.ts        fixture server for e2e
web/src/features/crypto/*            crypto section, add wallet sheet, wallet page, hooks
```

---

### Task 1: Contracts, schema and crypto plumbing

**Files:**
- Create: `shared/src/crypto.ts`, `server/src/crypto/http.ts`, `server/src/crypto/types.ts`
- Modify: `shared/src/{types,schemas,index}.ts`, `server/src/db/schema.ts`, `server/src/config.ts`, `.env.example`
- Create: `server/drizzle/0002_*.sql` (generated)
- Test: `shared/test/crypto.test.ts`, `server/test/crypto-http.test.ts`, `server/test/config.test.ts` (extend), `server/test/constraints.test.ts` (extend)

**Interfaces (produced; every later task relies on these names):**
- `shared/src/crypto.ts`: `EVM_CHAINS = ['ethereum'] as const`, `CHAINS = ['solana', ...EVM_CHAINS] as const`, `type Chain`, `type EvmChain`, `WALLET_FAMILIES = ['solana','evm'] as const`, `type WalletFamily`, `FAMILY_NAMES: Record<WalletFamily,string>` (`Solana`, `Ethereum`), `CHAIN_NAMES: Record<Chain,string>`, `NATIVE_SYMBOL: Record<Chain,string>` (`SOL ETH`), `NATIVE_TOKEN = 'native'`, `normalizeAddress(family: WalletFamily, raw: string): string | null` (trim; EVM `^0x[0-9a-fA-F]{40}$` → lowercase; Solana `^[1-9A-HJ-NP-Za-km-z]{32,44}$` unchanged; anything else null), `looksLikeSecret(text: string): boolean`, `TOKEN_MODES = ['auto','hidden','shown'] as const`, `type TokenMode`, `isTokenVisible(mode: TokenMode, priced: boolean): boolean` (`shown` → true, `hidden` → false, `auto` → priced).
- `shared/src/types.ts`: `ACCOUNT_TYPES = ['bank','cash','wallet']`, `MANUAL_ACCOUNT_TYPES = ['bank','cash']` (AccountCreate uses this), `SYNC_STATUSES = ['queued','syncing','ok','error']`, and the views:
  ```ts
  export type WalletChainView = { chain: Chain; status: SyncStatus; error: string | null; lastSyncedAt: string | null; historyDone: boolean; transfers: number };
  export type RoiView = { inMinor: number; netInMinor: number; roiMinor: number; roiPct: number | null };
  export type WalletView = { id: string; label: string; family: WalletFamily; address: string; archived: boolean; chains: WalletChainView[]; valueMinor: number; roi: RoiView; hiddenCount: number };
  export type TokenView = { chain: Chain; token: string; symbol: string; name: string; amount: string; priceUsd: number | null; valueMinor: number | null; mode: TokenMode; visible: boolean };
  export type WalletDetailView = { wallet: WalletView; tokens: TokenView[] };
  ```
  Money fields (`valueMinor`, `roi.*Minor`, `TokenView.valueMinor`) are in the requested display currency; `roiPct` is a fraction (`0.125` = 12.5 %).
- `shared/src/schemas.ts`: `WalletCreate` (strict) `{ label: trimmed 1..60, family, address }` — address refined with `normalizeAddress` (message `Enter a valid ${FAMILY_NAMES[family]} address.`) and rejected by `looksLikeSecret` first (issue message `That looks like a private key or seed phrase. Paste the public address instead.`). An EVM wallet always tracks every chain in `EVM_CHAINS`. `WalletPatch` (strict) `{ label?, archived? }`. `TokenModePut` `{ chain, token: 1..100, mode: TokenMode }`.
- Tables (Drizzle names in parentheses):
  - `wallets` (`wallets`): `account_id uuid pk → accounts.id`, `family text` check in families, `address text not null`, unique `(family, address)`.
  - `wallet_chains` (`walletChains`): `wallet_id → wallets.account_id on delete cascade`, `chain text` check in CHAINS, `status text not null default 'queued'` check in SYNC_STATUSES, `error text`, `last_synced_at timestamptz`, `history_done boolean not null default false`, `cursor text`; pk `(wallet_id, chain)`.
  - `wallet_tokens` (`walletTokens`): `wallet_id`, `chain`, `token text`, `symbol text`, `name text`, `decimals int`, `amount_raw numeric(78,0)` string, `price_usd double precision` null, `value_usd_minor bigint` null, `updated_at timestamptz`; pk `(wallet_id, chain, token)`.
  - `wallet_transfers` (`walletTransfers`): `id uuid pk default random`, `wallet_id`, `chain`, `tx_id text`, `seq text`, `token text`, `symbol text`, `decimals int`, `direction text` check in `('in','out')`, `amount_raw numeric(78,0)` string (always positive), `at timestamptz`, `usd_minor bigint` null, `price_status text not null default 'pending'` check in `('pending','priced','missing')`; unique `(wallet_id, chain, tx_id, seq)`; index `(chain, tx_id)`.
  - `token_meta` (`tokenMeta`): `chain`, `token`, `symbol`, `name`, `decimals`; pk `(chain, token)` (EVM metadata cache).
  - `token_modes` (`tokenModes`): `chain`, `token`, `mode text` check in `('hidden','shown')`; pk `(chain, token)`; no row means `auto`.
  Token keys: `'native'` for the chain's coin, the SPL mint as given (case-sensitive), the EVM contract lowercased.
- `Config` gains `heliusApiKey: string | null`, `alchemyApiKey: string | null`, `heliusRpcUrl`, `alchemyUrlTemplate`, `llamaUrl` (defaults in Global Constraints; empty string = null key).
- `server/src/crypto/types.ts`:
  ```ts
  export type Holding = { token: string; symbol: string; name: string; decimals: number; amountRaw: string };
  export type ChainTransfer = { txId: string; seq: string; token: string; symbol: string; decimals: number; direction: 'in' | 'out'; amountRaw: string; at: string };
  export type HistoryPage = { transfers: ChainTransfer[]; cursor: string | null; done: boolean };
  export interface ChainProvider {
    holdings(address: string, chain: Chain): Promise<Holding[]>;
    historyPage(address: string, chain: Chain, cursor: string | null): Promise<HistoryPage>;
  }
  export class MissingKeyError extends Error {}   // message is the user-facing copy
  export class ProviderError extends Error {}     // message is user-facing, never contains a key
  ```
  `cursor` is opaque to the caller; `done` means the provider has caught up to the chain head; the caller persists `cursor` after every page and passes it back next time.
- `server/src/crypto/http.ts`: `createLimiter(minIntervalMs: number, sleep?: (ms: number) => Promise<void>): <T>(fn: () => Promise<T>) => Promise<T>` (calls run one after another, spaced by at least `minIntervalMs`); `fetchJson(fetchImpl, url, init, { limiter, sleep?, maxTries = 5, parse = JSON.parse }): Promise<unknown>` — `parse(text)` turns the body into a value, so a caller can keep integers above 2^53 as strings before `JSON.parse` sees them (Task 4); retries HTTP 429 and 5xx with backoff `500 ms × 2^n` or `Retry-After` seconds, throws `ProviderError` with a message that has the URL's query string and any `/v2/<key>` path segment stripped.

- [ ] **Step 1: Write failing tests**

```ts
// shared/test/crypto.test.ts
it('normalizes addresses per family', () => {
  expect(normalizeAddress('evm', ' 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 ')).toBe('0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48');
  expect(normalizeAddress('solana', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')).toBe('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
  expect(normalizeAddress('solana', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48')).toBeNull();
  expect(normalizeAddress('evm', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')).toBeNull();
  expect(normalizeAddress('solana', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt0v')).toBeNull(); // 0 is not base58
});
it.each([
  ['twelve words', 'abandon ability able about above absent absorb abstract absurd abuse access accident'],
  ['24 words over lines', Array(24).fill('legal').join('\n')],
  ['64 hex', 'f'.repeat(64)],
  ['0x + 64 hex', '0x' + '1a'.repeat(32)],
  ['solana secret', '4'.repeat(88)],
  ['json keypair', JSON.stringify(Array.from({ length: 64 }, (_, i) => i))],
])('spots a secret: %s', (_, text) => expect(looksLikeSecret(text)).toBe(true));
it.each(['0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'my main wallet'])(
  'does not flag %s', (text) => expect(looksLikeSecret(text)).toBe(false));
it('decides token visibility', () => {
  expect([isTokenVisible('auto', true), isTokenVisible('auto', false), isTokenVisible('hidden', true), isTokenVisible('shown', false)])
    .toEqual([true, false, false, true]);
});
it('WalletCreate rejects a secret before the address check and normalizes the address', () => {
  const secret = WalletCreate.safeParse({ label: 'x', family: 'evm', address: 'f'.repeat(64) });
  expect(secret.error?.issues[0].message).toBe('That looks like a private key or seed phrase. Paste the public address instead.');
  expect(WalletCreate.parse({ label: ' Main ', family: 'evm', address: '0x' + 'A'.repeat(40) }))
    .toEqual({ label: 'Main', family: 'evm', address: '0x' + 'a'.repeat(40) });
  expect(WalletCreate.safeParse({ label: 'x', family: 'evm', address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' }).error?.issues[0].message)
    .toBe('Enter a valid Ethereum address.');
});
// server/test/crypto-http.test.ts
it('retries a 429 with Retry-After and strips the key from errors', async () => {
  const sleeps: number[] = [];
  const fake = vi.fn()
    .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'retry-after': '2' } }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ ok: 1 })));
  const sleep = async (ms: number) => void sleeps.push(ms);
  expect(await fetchJson(fake, 'https://x.test/v2/SECRET?api-key=SECRET', {}, { limiter: createLimiter(0, sleep), sleep })).toEqual({ ok: 1 });
  expect(sleeps).toContain(2000);
  const failing = vi.fn(async () => new Response('', { status: 500 }));
  const error = await fetchJson(failing, 'https://x.test/v2/SECRET?api-key=SECRET', {}, { limiter: createLimiter(0, sleep), sleep }).catch((e) => e);
  expect(error).toBeInstanceOf(ProviderError);
  expect(String(error.message)).not.toContain('SECRET');
  expect(failing).toHaveBeenCalledTimes(5);
});
it('spaces calls by the minimum interval', async () => { /* fake clock: two calls 0 ms apart → second waits 450 */ });
it('hands the raw body to a custom parse', async () => {
  const fake = vi.fn(async () => new Response('{"lamports":12345678901234567890}'));
  const parse = (text: string) => JSON.parse(text.replace(/"lamports":(\d+)/, '"lamports":"$1"'));
  expect(await fetchJson(fake, 'https://x.test', {}, { limiter: createLimiter(0), parse })).toEqual({ lamports: '12345678901234567890' });
});
```
Also extend `config.test.ts` (keys default to null, URLs default as in Global Constraints, `HELIUS_API_KEY=''` is null) and `constraints.test.ts` (`wallet_transfers` rejects direction `'sideways'`; the duplicate `(wallet_id, chain, tx_id, seq)` is rejected; `token_modes` rejects `'auto'`).

- [ ] **Steps 2–4** (plus `npm run db:generate -w server`; check the migration adds `'wallet'` to `account_type` and that the server test global setup migrates a fresh database cleanly).
- [ ] **Step 5: Commit** `Add the crypto wallet contracts, tables and HTTP plumbing`

---

### Task 2: Wallet API, ROI and net worth

**Files:**
- Create: `server/src/wallets/routes.ts`, `server/src/wallets/service.ts`, `server/src/wallets/roi.ts`
- Modify: `server/src/app.ts` (mount), `server/src/accounts/{routes,service}.ts`, `server/src/transactions/service.ts`, `server/src/board/{compute,service}.ts`, `server/src/jobs/index.ts` (`takeSnapshot` only)
- Test: `server/test/wallets.test.ts`, `server/test/roi.test.ts`, extend `accounts.test.ts`, `transactions.test.ts`, `board.test.ts`, `jobs.test.ts`

**Interfaces:**
- Consumes Task 1. Produces:
- `roiOf(entries: RoiEntry[], valueUsdMinor: number): RoiUsd` in `roi.ts`, with `RoiEntry = { direction: 'in' | 'out'; usdMinor: number | null; hidden: boolean }` and `RoiUsd = { inMinor: number; netInMinor: number; roiMinor: number; roiPct: number | null }`, following the ROI line in Global Constraints: skip `usdMinor === null` and `hidden`; `in` adds to `in` and `netIn`, `out` subtracts from `netIn`; `roi = value − netIn`; `roiPct = in > 0 ? roi / in : null`.
- `walletViews(db, rates, display, today, opts?: { includeArchived?: boolean }): Promise<WalletView[]>` and `walletDetail(db, id, rates, display, today): Promise<WalletDetailView>` in `service.ts`: value = Σ `value_usd_minor` of the wallet's tokens that are visible (`isTokenVisible(mode, value_usd_minor !== null)`), converted USD → display at `today`; ROI entries are the wallet's own `wallet_transfers` with `hidden = mode === 'hidden'` for their `(chain, token)`; ROI money is converted USD → display at `today`; `hiddenCount` = tokens not visible; `WalletChainView.transfers` = that chain's `wallet_transfers` count. Tokens sort visible first, then by value desc, then symbol. `TokenView.amount = rawToDecimal(amount_raw, decimals)` — Task 3 owns `rawToDecimal`; until it merges, implement the same signature locally in `service.ts` with a `// replaced by crypto/units.ts` note, and the controller swaps the import at merge.
- `cryptoUsdMinor(db): Promise<number>` — Σ visible token values of non-archived wallets.
- Routes (all behind auth, mounted at `/api`):
  - `GET /wallets?currency=USD|AZN` → `WalletView[]` (non-archived first, then archived; by label).
  - `POST /wallets` (`WalletCreate`) → 201 `WalletView`; creates the `accounts` row (`type 'wallet'`, `currency 'USD'`, opening 0, `openedOn` today, `name` = label), the `wallets` row and one `wallet_chains` row per chain (`solana` for Solana; every chain in `EVM_CHAINS`, today only `ethereum`, for EVM), all `queued`; then calls `deps.enqueueSync?.(id)` (Task 6 wires it; `AppDeps` gains optional `enqueueSync: (walletId: string) => void`). Same family and normalized address again → 409 `wallet_exists`, message `That wallet is already on the board.`; a secret → 400 `looks_like_secret` whose body is the fixed copy only (the input is never echoed or logged).
  - `PATCH /wallets/:id` (`WalletPatch`): label updates `accounts.name` too; `archived` sets `accounts.archived`. 404 `not_found` for an unknown id.
  - `GET /wallets/:id?currency=` → `WalletDetailView`.
  - `POST /wallets/:id/refresh` → 202 `WalletView` after setting every chain of the wallet to `queued` (unless `syncing`) and calling `enqueueSync`; archived → 409 `wallet_archived`.
  - `PUT /token-modes` (`TokenModePut`): `auto` deletes the row, else upserts. 204.
- Account guards: `GET /api/accounts` and `activeAccountViews` return only `bank`/`cash`. Creating or editing a transaction on a wallet account is allowed only for kind `income` (else 400 `wallet_income_only`, message `Only income can be recorded against a wallet.`); transfers, crypto moves and Set balance on a wallet → 400 `not_a_manual_account`, message `Pick a bank or cash account.`
- Net worth: `netWorth(accounts, rates, display, today, cryptoUsdMinor: number)` returns `cryptoMinor` = the crypto value in the display currency and `totalMinor = banksMinor + cryptoMinor`; `boardFor` and `takeSnapshot` pass `await cryptoUsdMinor(db)`; the snapshot stores `cryptoUsdMinor`.

- [ ] **Step 1: Write failing tests**

```ts
// roi.test.ts — USD minor
const e = (o: Partial<RoiEntry>): RoiEntry => ({ direction: 'in', usdMinor: 0, hidden: false, ...o });
it('computes ROI; gas only shows through the lower value', () => {
  // $1,000 in, $300 out, $5 of gas paid → value 69,500 instead of 70,000
  expect(roiOf([e({ usdMinor: 100000 }), e({ direction: 'out', usdMinor: 30000 })], 69500))
    .toEqual({ inMinor: 100000, netInMinor: 70000, roiMinor: -500, roiPct: -0.005 });
});
it('a move between two tracked wallets leaves both ROI $ unchanged apart from gas', () => {
  // wallet a: $1,000 in, then sends $500 to wallet b paying $2 of gas; b receives $500
  expect(roiOf([e({ usdMinor: 100000 }), e({ direction: 'out', usdMinor: 50000 })], 49800))
    .toEqual({ inMinor: 100000, netInMinor: 50000, roiMinor: -200, roiPct: -0.002 });
  expect(roiOf([e({ usdMinor: 50000 })], 50000)).toEqual({ inMinor: 50000, netInMinor: 50000, roiMinor: 0, roiPct: 0 });
});
it('skips unpriced and hand-hidden transfers', () => {
  expect(roiOf([e({ usdMinor: null }), e({ usdMinor: 900, hidden: true }), e({ usdMinor: 1000 })], 1500))
    .toEqual({ inMinor: 1000, netInMinor: 1000, roiMinor: 500, roiPct: 0.5 });
});
it('has no ROI % without money in', () => expect(roiOf([], 0)).toEqual({ inMinor: 0, netInMinor: 0, roiMinor: 0, roiPct: null }));
```
`wallets.test.ts`: create Solana and Ethereum wallets (each gets one `queued` chain, `enqueueSync` called with the id); uppercase duplicate → 409; secret → 400 with the fixed message and the secret absent from the response body and from captured `console.*` output; detail view with seeded `wallet_tokens` (one priced, one unpriced spam, one hand-hidden priced, one hand-shown unpriced) → value, `hiddenCount 2`, token order, AZN conversion at 1.7; `PUT /token-modes` applies to a second wallet on the same chain; PATCH with `chains` → 400; archive drops the wallet from `cryptoUsdMinor`. `accounts.test.ts`: wallet accounts are absent from `GET /api/accounts`. `transactions.test.ts`: income into a wallet → 201 and the wallet value is unchanged; expense, transfer, crypto move and Set balance on a wallet → 400 with the codes above. `board.test.ts`/`jobs.test.ts`: seeded wallet tokens appear in `netWorth.cryptoMinor` (AZN) and in the snapshot's `cryptoUsdMinor`.

- [ ] **Steps 2–4**
- [ ] **Step 5: Commit** `Add the wallet API with value, ROI and net worth`

---

### Task 3: Units and DefiLlama prices

**Files:**
- Create: `server/src/crypto/units.ts`, `server/src/crypto/prices.ts`
- Create: `server/test/fixtures/crypto/llama-current.json`, `llama-batch-historical.json` (record live with `curl` from the research file's calls, which cover SOL, ETH, Solana USDC and Ethereum USDC, plus one made-up id that comes back absent)
- Test: `server/test/units.test.ts`, `server/test/prices.test.ts`

**Interfaces:**
- `rawToDecimal(amountRaw: string, decimals: number): string` — no trailing zeros, no exponent (`('1500000', 6)` → `'1.5'`, `('5', 9)` → `'0.000000005'`, `('0', 18)` → `'0'`).
- `usdMinorOf(amountRaw: string, decimals: number, priceUsd: number): number` — exact: the price is turned into a decimal string (`priceUsd.toPrecision(15)`, exponent form allowed) and parsed into a BigInt fraction; cents rounded half away from zero.
- `priceId(chain: Chain, token: string): string` — EVM native → `<prefix>:0x0000000000000000000000000000000000000000`; Solana native → `solana:So11111111111111111111111111111111111111112`; tokens → `<prefix>:<token>`.
- `createPriceClient(fetchImpl, baseUrl, limiter)` → `{ current(ids: string[]): Promise<Map<string, number>>; historical(requests: { id: string; at: string }[]): Promise<Map<string, number>> }` — `current` chunks at 100 ids per `/prices/current/{ids}` call; `historical` uses `/batchHistorical?coins=<urlencoded json>` with URLs kept under 8,000 chars and keys results as `${id}@${at}`, accepting a point only when its `timestamp` is within 6 hours of `at`; both drop prices with `confidence < 0.9` and absent ids (absent = no entry in the map).

- [ ] **Step 1: Write failing tests**

```ts
it('keeps exact value for huge amounts and tiny prices', () => {
  expect(usdMinorOf('1000000000000000000000', 9, 3e-9)).toBe(300000);
  expect(usdMinorOf('123456789012345678901234', 18, 1485.114332)).toBe(18334744674);
  expect(usdMinorOf('5', 0, 0.001)).toBe(1);   // 0.5 cents rounds away from zero
  expect(usdMinorOf('4', 0, 0.001)).toBe(0);
});
it('formats raw amounts', () => expect([rawToDecimal('1500000', 6), rawToDecimal('5', 9), rawToDecimal('0', 18)]).toEqual(['1.5', '0.000000005', '0']));
it('maps price ids', () => {
  expect(priceId('ethereum', 'native')).toBe('ethereum:0x0000000000000000000000000000000000000000');
  expect(priceId('solana', 'native')).toBe('solana:So11111111111111111111111111111111111111112');
  expect(priceId('ethereum', '0xabc')).toBe('ethereum:0xabc');
});
it('returns only confident, known prices', async () => { /* fixture: absent id missing from the map; a fixture copy edited to confidence 0.5 is dropped */ });
it('chunks 250 ids into three current calls', async () => { /* fake fetch counts calls; every URL < 9000 chars */ });
it('prices history at the requested moment within six hours', async () => { /* fixture batchHistorical → `${id}@${at}` keys; a point 7 h away is ignored */ });
```
- [ ] **Steps 2–4**
- [ ] **Step 5: Commit** `Add exact token math and the DefiLlama price client`

---

### Task 4: Solana provider (Helius)

**Files:**
- Create: `server/src/crypto/solana.ts`
- Create: `server/test/fixtures/crypto/helius-search-assets.json`, `helius-txs-page1.json`, `helius-txs-page2.json` (built from the research file's documented shapes; page 1 has a `paginationToken`, page 2 has `null`)
- Test: `server/test/solana.test.ts`

**Interfaces:**
- `createSolanaProvider({ fetchImpl, rpcUrl, apiKey, dasLimiter, rpcLimiter }): ChainProvider` (JSON-RPC `POST ${rpcUrl}/?api-key=${apiKey}`; DAS calls go through `dasLimiter`, the rest through `rpcLimiter`) (throws `MissingKeyError('Add HELIUS_API_KEY to .env to sync Solana wallets.')` from every method when `apiKey` is null).
- `holdings`: `searchAssets` (`tokenType: 'fungible'`, `options.showNativeBalance: true`, `limit: 1000`, page until fewer than `limit`) → native SOL from `nativeBalance.lamports` (decimals 9, symbol SOL) when it is non-zero, plus each item `{ token: id, symbol: token_info.symbol ?? content.metadata.symbol ?? '', name: content.metadata.name ?? '', decimals, amountRaw }`. When `nativeBalance` is absent, call `getBalance` instead. Every Helius call passes `fetchJson` a `parse` (exported as `heliusParse` for tests) that quotes the integer values of `balance` and `lamports` with a regex before `JSON.parse`, so they keep every digit.
- `historyPage(address, 'solana', cursor)`: `getTransactionsForAddress` with `transactionDetails 'full'`, `encoding 'jsonParsed'`, `maxSupportedTransactionVersion 0`, `sortOrder 'asc'`, `limit 100`, `filters { status: 'any', tokenAccounts: 'balanceChanged' }`; cursor forms: `null` (from the start), `page:<paginationToken>`, `slot:<n>` (adds `filters.slot = { gt: n }`). Returns `done: true` and cursor `slot:<last slot seen>` (or the incoming `slot:` cursor when nothing new) when `paginationToken` is null.
- Per transaction (pure `solanaLedger(tx, address): ChainTransfer[]`, exported for tests): native delta = `post − pre` lamports of the wallet's account index, plus `meta.fee` added back when `accountKeys[0]` is the wallet (the fee is gas, not an outflow; see the ROI line in Global Constraints), one entry `seq 'native'` when the result is non-zero; token deltas summed per mint over `pre/postTokenBalances` whose `owner` is the wallet, one entry per non-zero mint with `seq` = mint; direction by sign, `amountRaw` absolute; `at` from `blockTime` (ISO; a null `blockTime` skips the transaction). `txId` = first signature.
- A Helius JSON-RPC `error` object becomes `ProviderError` with the copy `Helius refused the request: <error.message>`.

- [ ] **Step 1: Write failing tests** — holdings from the fixture (SOL plus two SPL tokens; a 9-decimal balance above 2^53 keeps every digit); `solanaLedger` cases: a received SPL transfer into the ATA (one `in`), a sent SOL transfer paid by the wallet (one `out` of exactly the amount sent, the fee left out), a swap USDC → SOL (one `out` USDC, one `in` native), a failed transaction (no entries), a transfer received where someone else paid the fee (one `in` of the full amount); paging: `null` → `page:<token>` → `done` with `slot:<last>`; then `slot:<n>` sends `filters.slot.gt`; missing key → `MissingKeyError`; RPC error → `ProviderError` without the key.
- [ ] **Steps 2–4**
- [ ] **Step 5: Commit** `Add the Helius provider for Solana holdings and history`

---

### Task 5: EVM provider (Alchemy, Ethereum)

**Files:**
- Create: `server/src/crypto/evm.ts`
- Create: `server/test/fixtures/crypto/alchemy-*.json` (block number, balance, token balances, token metadata, asset transfers from/to with two pages)
- Test: `server/test/evm.test.ts`

**Interfaces:**
- `ALCHEMY_SLUG: Record<EvmChain, string>`; `createEvmProvider({ fetchImpl, urlTemplate, apiKey, db, transfersLimiter, rpcLimiter }): ChainProvider` (`MissingKeyError('Add ALCHEMY_API_KEY to .env to sync Ethereum wallets.')` when the key is null). URL = `urlTemplate.replace('{slug}', slug) + '/' + apiKey`.
- `holdings`: `eth_getBalance` (native, decimals 18, symbol from `NATIVE_SYMBOL`, skipped when zero) + `alchemy_getTokenBalances [address, 'erc20', { maxCount: 100, pageKey }]` paged, non-zero only (hex → decimal string with BigInt); metadata from `token_meta`, fetching `alchemy_getTokenMetadata` only for unknown contracts and storing it (missing decimals → the token is skipped).
- `historyPage(address, chain, cursor)`: cursor JSON `{ "head": <hex block the run targets>, "out": <next fromBlock hex>, "in": <next fromBlock hex> }`; `null` means start at `0x0`. One call per invocation: when `out` < head fetch the `fromAddress` stream page, else the `toAddress` stream page (`category: ['external','internal','erc20']`, `excludeZeroValue: true`, `withMetadata: true`, `order: 'asc'`, `maxCount: '0x3e8'`, `fromBlock` = stream cursor, `toBlock` = head). A page that returns a `pageKey` sets the stream cursor to its last `blockNum` (rows already stored are deduplicated by the unique key); a page without one sets it to `head + 1`. When both streams pass `head`, the page is `done`; the next call (cursor with both streams past head) reads a new head with `eth_blockNumber` and starts a new run.
- Ledger mapping (pure `evmLedger(transfers, address, chain)`, exported): `seq` = `uniqueId`; `direction` from `from`/`to` (a self-transfer or a zero amount gives no entry); `token` = `'native'` for external/internal, else `rawContract.address` lowercased; amount from `rawContract.value` (hex → decimal); decimals from `rawContract.decimal` (hex) or `token_meta`; `at` from `metadata.blockTimestamp`. Gas is not fetched: it never enters ROI (Global Constraints), and the balance already reflects it.

- [ ] **Step 1: Write failing tests** — holdings (zero balances skipped, metadata cached: a second call makes no metadata request); `evmLedger`: an incoming USDC (`erc20`, 6 decimals), an outgoing ETH, an internal ETH receipt, a zero-value contract call (no entry), a self-transfer (none); paging across two `fromAddress` pages then the `toAddress` stream then `done`; requests go to the `eth-mainnet` URL with `internal` in `category`; missing key → `MissingKeyError`.
- [ ] **Steps 2–4**
- [ ] **Step 5: Commit** `Add the Alchemy provider for Ethereum holdings and history`

---

### Task 6: Sync engine, jobs and the probe script

**Files:**
- Create: `server/src/crypto/sync.ts`, `server/scripts/crypto-probe.ts`
- Modify: `server/src/jobs/index.ts`, `server/src/index.ts`, `server/src/app.ts` (`enqueueSync` wiring), `server/package.json` (`crypto:probe` script), `README.md`
- Test: `server/test/sync.test.ts`, extend `jobs.test.ts`

**Interfaces:**
- Consumes Tasks 1–5. `createSyncQueue({ db, providers: { solana: ChainProvider; evm: ChainProvider }, prices, clock, log? }) → { enqueue(walletId: string): void; enqueueAll(): void; idle(): Promise<void> }` — one wallet at a time; enqueuing a wallet already queued or running is a no-op.
- `syncWallet(walletId)` for each of its chains: set `syncing`; holdings → replace the chain's `wallet_tokens` (delete tokens no longer held), price them with `prices.current` (`price_usd` and `value_usd_minor` or nulls); history → call `historyPage` until `done` or 50 pages, inserting transfers with `onConflictDoNothing` and saving `cursor` after every page, `history_done = true` once a page is `done`; then price `pending` transfers in batches of 100 via `prices.historical` (`priced` with `usd_minor`, or `missing`); finally `ok`, `last_synced_at = now`, `error = null`. `MissingKeyError` / `ProviderError` / any error → `error` status with the error's message (unknown errors: `Couldn’t sync. Try again later.`) and the stored tokens and transfers untouched; the next chain still runs.
- `refreshPrices(db, prices)`: re-prices every `wallet_tokens` row with one `current` call per 100 ids.
- Jobs (registered in `startJobs` behind the existing `BOARD_JOBS` flag): wallet sync `'0 */6 * * *'` → `enqueueAll()` (non-archived wallets); prices `'7 * * * *'` → `refreshPrices`; at startup `enqueueAll()` for wallets with any chain not `history_done` or still `queued`/`syncing` (a restart mid-backfill resumes from the stored cursor). The 23:55 snapshot already reads stored values (Task 2).
- `server/src/index.ts` builds the providers from config with the limiters in Global Constraints and passes `enqueueSync` into `createApp`.
- `npm run crypto:probe -w server -- <solana|ethereum> <address> [--record <dir>]` uses `.env` keys, runs holdings and up to 3 history pages for that chain, prints holdings with prices and the ledger with USD values, and with `--record` writes each raw response body to `<dir>/<n>-<method>.json` (keys stripped from anything written). It never writes to the database.
- README: getting free Helius and Alchemy keys, the `.env` lines, the supported chains (Solana, Ethereum) and what adding another EVM chain takes (Global Constraints), the probe script and how to turn its recordings into fixtures, what ROI counts.

- [ ] **Step 1: Write failing tests** (fake providers and prices; real test database)

```ts
it('syncs holdings, history and prices for every chain', async () => { /* a Solana and an Ethereum wallet: tokens stored with value, transfers priced, both chains ok, history_done */ });
it('resumes after an interrupted page without duplicates', async () => {
  // provider throws ProviderError on page 2 of 3 → chain error, cursor = page-1 cursor, rows of page 1 stored;
  // second run continues from that cursor, the final row count equals the transfers in the three pages
});
it('keeps the last value when a sync fails', async () => { /* after a good sync, holdings throw → status error with the message, cryptoUsdMinor unchanged */ });
it('marks a missing key as an error on that family only', async () => { /* solana MissingKeyError, evm fine */ });
it('runs one wallet at a time and ignores duplicate enqueues', async () => { /* enqueue(a) twice + enqueue(b) → provider calls a then b, a once */ });
it('marks unpriceable transfers missing and never asks again', async () => {});
it('refreshes prices hourly for all holdings', async () => {});
```
`jobs.test.ts`: the two new schedules are registered with the expressions above; startup enqueues only wallets with unfinished history.

- [ ] **Steps 2–4**
- [ ] **Step 5: Commit** `Sync wallets in a queue every six hours, refresh prices hourly and add the probe script`

---

### Task 7: Web — crypto section, add wallet, wallet page

**Files:**
- Create: `web/src/features/crypto/{hooks.ts,CryptoSection.tsx,AddWalletSheet.tsx,WalletPage.tsx,TokenList.tsx,format.ts}`, tests `CryptoSection.test.tsx`, `AddWalletSheet.test.tsx`, `WalletPage.test.tsx`, `format.test.ts`
- Modify: `web/src/features/accounts/AccountsPage.tsx` (renders `CryptoSection` below the manual accounts), `web/src/app/router.tsx` (`/accounts/wallets/:id`), `web/src/lib/queries.ts` (`queryKeys.wallets`, `queryKeys.wallet(id)`), `web/src/features/transactions/QuickAddSheet.tsx` + `TransactionForm.tsx` (income "Received into" lists wallets after accounts, as `<label> · wallet`)

**Interfaces:**
- Consumes the Task 1 contracts and the Task 2 routes (mock them with the existing `mockApi` helpers).
- `useWallets()` (`['wallets', currency]`, polls every 2 s while any chain is `queued` or `syncing`, and invalidates `['board']` when polling stops), `useWallet(id)`, `useAddWallet()`, `useRefreshWallet()`, `usePatchWallet()`, `useTokenMode()` — every mutation invalidates `['wallets']` and `['board']`; the token mode one also `['wallet']`.
- Copy (exact):
  - Section heading `Crypto`; empty state `No wallets yet. Add a public address to follow its balance.`; button `Add wallet`; toast `Wallet added`.
  - Row: label, network name, value (`RollingNumber`), ROI `+$123.45 · 12.5%` (pomegranate when negative; `—` when `roiPct` is null), status line `Synced 2 h ago` / `Loading history… 1,240 transfers` / `Waiting to sync` / the chain's error text.
  - Sheet `Add wallet`: fields `Label`, `Network` (`Solana` | `Ethereum`, from `FAMILY_NAMES`), `Address`; helper under Address `Public address only. The app never asks for a private key or seed phrase.`; when `looksLikeSecret` matches the typed or pasted text the field is cleared at once, Save stays disabled and the error reads `That looks like a private key or seed phrase. Never share it. Paste the public address instead.` — the value never reaches state that is sent.
  - Wallet page: label (rename via the existing field pattern), shortened address with a `Copy address` button, value, ROI block (`Money in`, `Net in`, `Gain`, `Return`), one row per chain with status and `Refresh`, token list (symbol, chain, amount, value, `Hide`), collapsed `Hidden tokens (N)` group with `Show`, and `Archive wallet` (two-tap confirm as in plan 1).
- `formatTokenAmount(amount: string): string` — at most 6 significant decimals, thousands separators, `<0.000001` for dust.

- [ ] **Step 1: Write failing tests** — empty state; list with value and ROI in AZN; polling stops when all chains are `ok` and the board is invalidated; the secret guard (paste a 12-word phrase → field empty, error shown, Save disabled, no request recorded by `mockApi`); add an Ethereum wallet → request body `{ label, family: 'evm', address }`; wallet page hides and shows a token (PUT body), archive two-tap; quick add income lists a wallet and posts its id; `formatTokenAmount` cases.
- [ ] **Steps 2–4** (run the web suite three times; it must stay green with no warnings)
- [ ] **Step 5: Commit** `Add the crypto section, the add wallet sheet and the wallet page`

---

### Task 8: End to end, stub server and design pass

**Files:**
- Create: `server/scripts/crypto-stub.ts` (serves the Task 3–5 fixtures for the three base URLs on port 4200: Helius JSON-RPC by `method`, Alchemy by path slug and `method`, DefiLlama by path), `web/e2e/crypto.spec.ts`
- Modify: `web/playwright.config.ts` (start the stub; server env `HELIUS_API_KEY=e2e`, `ALCHEMY_API_KEY=e2e`, `HELIUS_RPC_URL=http://localhost:4200/helius`, `ALCHEMY_URL_TEMPLATE=http://localhost:4200/alchemy/{slug}`, `LLAMA_URL=http://localhost:4200/llama`; jobs stay off, syncs come from the add/refresh routes), `README.md` (e2e note)

- [ ] **Step 1: Write the e2e** (390 px, all three projects): add a Solana wallet and an Ethereum wallet → both reach `Synced`; values and ROI match the fixtures; the board net worth band's crypto part equals the sum; hide a token → value drops and `Hidden tokens (1)` appears; paste a seed phrase into Address → refused with no request (watch `page.on('request')`); record income into a wallet from quick add → the wallet value is unchanged; archive a wallet → it leaves net worth. Screenshots of every crypto screen to `web/e2e/screenshots/`.
- [ ] **Step 2: Design pass** at 390 px over the crypto screens with the plan 1 rules (no overflow, 44 px targets, visible focus, nothing hidden behind the nav or the Add expense button, long labels and long token names truncate, contrast check passes); fix what fails.
- [ ] **Step 3: Full verification** — typecheck, shared, server, web ×3, build, contrast, `npm run e2e`; nothing left running on 4100/4200/5273.
- [ ] **Step 4: Commit** `Add crypto end-to-end tests with a fixture server and polish the crypto screens`

---

## Execution waves

1. Task 1 alone (it fixes the contracts and the schema).
2. Tasks 2, 3, 4, 5 and 7 in parallel, each in its own worktree from Task 1's head.
3. Task 6 (needs 2–5).
4. Task 8.
