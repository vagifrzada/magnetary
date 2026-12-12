# Magnetary

A private, desktop-first app for money, days and goals. It answers four questions: how much do I have,
where does it go, how much can I still spend this month, and what am I doing today. It has five places in the
bottom bar:

- **Home**: one screen of tiles. A greeting, today's to-dos (tick them right there) and note, net worth with its
  change this month, the crypto wallets, the monthly bills that are still due, how fast the month's spending is
  going, this week's goals, and what is spent against each category limit.
- **Expenses**: two tabs under one month switcher. Monthly bills is the month's list of bills to tick off (Mark paid
  records the expense), with one-off bills for that month and a note; a future month's list can be seen, and paid early,
  before it starts. The bills themselves have their own pages: add, edit, switch on and off, archive, and see every
  month each was paid. Analytics shows the month in seven charts: the spending pace, where it went by category, the
  last six months, day by day, bills against everyday spending, income against spending, and the biggest expenses.
- **Checklist**: a to-do list for each day; unfinished to-dos carry over. Checklist templates add to-dos on a schedule
  (every day, weekdays, weekends or chosen days), a future day's list is previewed ahead of time, and Fill from
  template adds a template's to-dos to a day by hand. Each day also has a note, written in markdown: bold, lists,
  links and tables, with a Preview next to Write.
- **Goals**: goals for the week, the month and the year. Tick them off or give them a number to reach, reorder them,
  move an unfinished one to the next period, and archive them. This week's progress is on Home.
- **More**: Accounts (bank and cash kept by hand, with Set balance when the real balance drifts, Move money between
  accounts, and public crypto wallets), Transactions (expenses, income and transfers, each paid from an account) and
  Settings (categories and their limits).

Every amount is in USD or AZN, switched at the top, using the Central Bank of Azerbaijan's daily rates.

It is an npm-workspaces monorepo: `shared/` (money and date helpers, schemas, API types), `server/` (Express 5 API on
PostgreSQL through Drizzle) and `web/` (React with Vite, Tailwind and Motion). Each feature is a module (money,
checklist, expenses, crypto, goals, home) with its own folder in all three, and a new module is added to the registry in
`server/src/modules/index.ts` and `web/src/modules/index.ts`. `CLAUDE.md` describes the module contract.

## Run it in Docker

The whole app (Postgres, the API and the web app) runs from one `docker-compose.yml`. Copy `.env.example` to `.env`,
put a password hash in it (see below), then:

```sh
npm run up       # builds and starts everything; open http://localhost:8080
npm run down     # stops it; the data stays in the pgdata volume
```

## Run it locally

You need Node.js 22 or newer and Docker.

```sh
npm i
npm run db:up                  # PostgreSQL 17 in Docker on 127.0.0.1:5433
cp .env.example .env
npm run hash-password -w server -- 'your password'
```

Put the printed hash into `.env` in single quotes, so its `$` signs stay as they are:
`MAGNETARY_PASSWORD_HASH='$2b$12$...'`. Then:

```sh
npm run db:migrate -w server
npm run seed -w server         # the default categories and monthly bills (every module's seed)
npm run dev                    # API on :4000, web on :5173
```

Open http://localhost:5173 and log in with your password. To try it at phone size, use the
browser's device toolbar.

### Settings

All settings live in `.env` (see `.env.example`). Variables already set in the shell win over the
file.

| Variable                            | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                      | The app's database.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `TEST_DATABASE_URL`                 | The database the server tests use.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `E2E_DATABASE_URL`                  | The database `npm run e2e` empties and fills. Default `magnetary_test_e2e` on localhost.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `MAGNETARY_PASSWORD_HASH`           | The bcrypt hash of your login password.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `APP_TZ`                            | The time zone that decides what "today" is. Default `Asia/Baku`.                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `PORT`                              | The API port. Default `4000`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `COOKIE_SECURE`                     | `true` behind HTTPS, `false` on localhost.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `MAGNETARY_JOBS`                    | Set to `off` to skip the scheduled jobs: the daily rates sync from the Central Bank (10:15), the net worth snapshot (23:55), filling today's checklist from its templates (just after midnight) and the new month's bills list (the 1st), the wallet sync (every six hours) and the crypto price refresh (hourly). The end-to-end run uses it so it never calls out to the internet on its own. While the database has no rates at all (a first run that started offline), the sync is retried every 5 minutes until it works. |
| `ALCHEMY_API_KEY`                   | Syncs Solana and Ethereum wallets. Optional: without it wallets show an error and nothing else is affected.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `ALCHEMY_URL_TEMPLATE`, `LLAMA_URL` | Base URLs of the two services, for tests only. The defaults are the real ones.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

### Crypto wallets

The Crypto section follows public addresses, read-only. The app never asks for, takes or stores a private key or a
seed phrase, and it refuses text that looks like one.

One free key covers both chains: sign up at alchemy.com, create an app, turn on Ethereum Mainnet and Solana Mainnet
under its networks, and copy its API key into `.env` (the line is already in `.env.example`):

```
ALCHEMY_API_KEY=...
```

The chains are Solana and Ethereum. Prices come from DefiLlama, which needs no key. Solana token names come from
DefiLlama too, so a token it has no price for shows by its shortened address, and Solana tokens have no icons (SOL keeps
its own). Alchemy's Solana DAS calls, which carry names and icons, answered 503 when this was built. Adding another Ethereum-style chain
later means adding it to `EVM_CHAINS` in `shared/src/modules/crypto/crypto.ts`, to `CHAIN_NAMES` and `NATIVE_SYMBOL`, to
`ALCHEMY_SLUG` in `server/src/modules/crypto/evm.ts` and to the price prefixes in `server/src/modules/crypto/prices.ts`;
giving the add wallet sheet a chain picker; and inserting `wallet_chains` rows for the EVM wallets that already exist.
`docs/superpowers/research/2026-12-10-crypto-data-sources.md` has the Alchemy names and the free-tier gaps of each chain
(no internal transfers on Arbitrum and OP Mainnet, no block timestamps on BNB Chain).

Wallets sync one at a time, every six hours and whenever one is added or refreshed by hand. A new wallet loads its
history page by page. A run reads at most 50 pages; a chain with history left goes back to "Waiting to sync" and the
wallet joins the back of the queue, so other wallets take their turn and it shows "Loading history…" while it runs,
until the history is done. After a restart the sync resumes from where it stopped. Token prices are refreshed every
hour. A failed sync keeps the last values and shows its reason on the wallet.

ROI per wallet: `in` is the USD value of the tokens that arrived, priced when they arrived, and `net in` is `in` minus
the USD value of the tokens that left, priced when they left. ROI in dollars is the current value minus `net in`, and
ROI in percent is that divided by `in` (empty when `in` is 0). Gas is not counted as money out, because it already
lowers the balance. A transfer between two wallets on the board counts as out of one and in to the other, so moving
money between your own wallets leaves each ROI as it was. Tokens you hid and transfers with no price at the time are
left out. Solana token-owner history may not reach back before about December 2022 (Helius had that limit; Alchemy's
reach is unchecked), so ROI for a wallet older than that can read high.

#### The probe script

```sh
npm run crypto:probe -w server -- solana <address>
npm run crypto:probe -w server -- ethereum <address> --record /tmp/eth
```

It uses the keys in `.env`, reads the holdings and up to three pages of history of that one address, and prints them
with USD values. It never writes to the database. For Solana it also says whether `getTransactionsForAddress` answers on
your plan, and whether it accepted `maxSupportedTransactionVersion: 0`. A refusal is printed as a message, not a stack trace.

With `--record <dir>` it writes every raw response to `<dir>/<n>-<method>.json`, with the keys removed. To turn a
recording into a test fixture, copy the file into `server/test/fixtures/crypto/` under the name the test reads (for
example `2-getTokenAccountsByOwner.json` becomes `solana-token-accounts.json`), and check that the address and amounts in it are
ones you are happy to commit.

### Passwords and sessions

A login lasts 90 days. Changing the password ends every session: put the new hash in
`MAGNETARY_PASSWORD_HASH`, restart the server, and everybody (including you) logs in again with the new
password. Each session remembers a short fingerprint of the hash it was made under, and the server
rejects a session whose fingerprint no longer matches. The next login deletes those old sessions, so
putting an old hash back does not bring them to life.

To log everybody out without changing the password (a lost phone, say):

```sh
npm run revoke-sessions -w server   # empties the sessions table of DATABASE_URL
```

## Tests

```sh
npm test              # unit and API tests for shared, server and web
npm run typecheck
```

The server tests need the Docker database up (`npm run db:up`). They use `TEST_DATABASE_URL`, which
is created and migrated on first run.

### End-to-end on a phone

```sh
npm run db:up
npx playwright install chromium webkit   # once
npm run e2e
```

`npm run e2e` resets its own database (`magnetary_test_e2e`, created if missing), stores fixed exchange
rates for today, builds the web app and starts it on port 5273 with the API on port 4100 and
`MAGNETARY_JOBS=off`. It then runs the specs in `web/e2e/` on an iPhone 13 screen three times: Chromium,
Chromium with reduced motion, and WebKit. The servers stop when the run ends.

The crypto wallets sync against a third server on port 4200, `server/scripts/crypto-stub.ts`, which answers
for Alchemy (Solana and Ethereum) and DefiLlama from the recorded fixtures in `server/test/fixtures/crypto/`. The API
runs with dummy keys and the stub's URLs, which win over anything in `.env`, so the run never calls a
live provider or uses a real key. A request the stub has no fixture for is a 404 that names it.

The reset script empties every table, so it refuses any database whose name does not start with
`magnetary_test` or whose host is not `localhost` or `127.0.0.1`. The run reads `E2E_DATABASE_URL` and never
`TEST_DATABASE_URL`, so the server tests' database stays untouched. To use another database, set it, for
example `E2E_DATABASE_URL=postgres://magnetary:magnetary@localhost:5433/magnetary_test_mine npm run e2e`.

The run logs in with a test-only password. It saves a screenshot of every step to
`web/e2e/screenshots/<project>/`, which git ignores. Every screen is also checked for what breaks on a phone: nothing
wider than the screen and every tap target at least 44 px. `home-long.spec.ts` fills Home with a balance of
1,234,567.89 ₼ and 60-character wallet and bill names.

### Design checks

```sh
npx tsx web/scripts/check-contrast.ts   # text colours meet WCAG AA on every surface; marks-only colours are never text
npx tsx web/scripts/check-font.ts       # the font has the Azerbaijani letters and tabular figures
```

## What comes next

Deploying to a server comes in plan 3.
