# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

"Board": a private, single-user, phone-first web app for money (manual bank/cash accounts, expenses, transfers,
monthly bills, category limits, net worth in USD or AZN) and days (a to-do list and a note per day). It is an
npm-workspaces monorepo:

- `shared/`: zod schemas, API types, money and date helpers. It ships TypeScript source (no build step); the server
  bundle inlines it (`server/tsup.config.ts`).
- `server/`: Express 5 API on PostgreSQL 17 through Drizzle.
- `web/`: React 19 SPA (Vite, Tailwind 4, Motion, TanStack Query, React Router).

The design spec is `docs/superpowers/specs/2026-12-08-budget-tracker-design.md`. Plan 1 (`docs/superpowers/plans/2026-12-08-…`)
is built. Plan 2, crypto wallets, is `docs/superpowers/plans/2026-12-10-budget-tracker-crypto.md`, with verified provider
details in `docs/superpowers/research/`. Plan 3 is deployment (Express serving the built web app, Docker, the owner's VPS).

## Commands

Node 22+ and Docker. Settings come from the root `.env` (copy `.env.example`); variables already in the shell win.

```sh
npm run db:up                      # Postgres 17 on 127.0.0.1:5433 (creates board and board_test)
npm run dev                        # API on :4000 (tsx watch) + Vite on :5173, which proxies /api
npm test                           # Vitest: shared, then server, then web
npm run typecheck                  # tsc --noEmit for all three packages
npm run e2e                        # Playwright on an iPhone 13: chromium, chromium reduced-motion, webkit

npm test -w server -- test/bills.test.ts               # one file
npm test -w web -- src/features/days -t '<test name>'  # a path and a test name
npm run e2e -w web -- e2e/days-date.spec.ts --project=webkit

npm run db:generate -w server      # after editing server/src/db/schema.ts: writes SQL to server/drizzle/
npm run db:migrate -w server
npm run seed -w server
npm run hash-password -w server -- 'password'   # for BOARD_PASSWORD_HASH; single-quote it in .env (it has $ signs)
npm run revoke-sessions -w server

npx tsx web/scripts/check-contrast.ts   # text colours meet WCAG AA on every surface; saffron is never text
npx tsx web/scripts/check-font.ts       # the font has every Azerbaijani letter and tabular figures
```

There is no ESLint and no format script. Follow `.prettierrc.json`: single quotes, 120 columns.

- **Server tests** need `npm run db:up`. They use `TEST_DATABASE_URL`, which `server/test/global-setup.ts` creates and
  migrates. Test files run one at a time because they share one database.
- **e2e** uses its own database (`E2E_DATABASE_URL`, default `board_test_e2e`), which every spec resets. It runs the API
  on :4100 with `BOARD_JOBS=off` and fixture rates, and serves a production build of the web app on :5273. The e2e
  config is `web/e2e/env.ts`.
- **Anything that empties tables** goes through `server/test/db-guard.ts`, which only allows a database whose name
  starts with `board_test` on localhost.

## Architecture

### Server

- **Dependencies are injected.** `createApp(deps)` (`server/src/app.ts`) takes
  `AppDeps = { db, clock, passwordHash, secureCookies, fetchImpl }`. Only `server/src/index.ts` wires real ones: it runs
  migrations and `seedDefaults` on every boot, then starts the jobs. Tests use `testDeps()` from `server/test/helpers.ts`:
  a fixed clock on `TEST_TODAY`, and a `fetchImpl` that throws on any call. Tests never touch the network. External
  clients take `fetchImpl` and are tested against fixtures in `server/test/fixtures/`.
- **Each domain folder** (`accounts`, `transactions`, `bills`, `days`, `board`, `reports`, `categories`, `auth`) exports
  a `xxxRouter(deps)` factory. Pure logic lives in its own module for unit tests: `board/compute.ts`,
  `bills/occurrence.ts`, `days/dayview.ts`. `DbExecutor` (`accounts/service.ts`) is either the db or a transaction
  handle, so service functions compose inside `db.transaction`.
- **Validation and errors.** Handlers call `Schema.parse(req.body)` with schemas from `@board/shared`. Express 5 passes
  errors thrown in async handlers to `errorHandler` (`server/src/errors.ts`). A `ZodError` becomes
  400 `{ error: 'validation', issues }`. `HttpError(status, code, details)` becomes `{ error: code, details }`. The codes
  are snake_case strings that the web app matches on (`id_conflict`, `account_archived`, `rates_missing`, …).
- **Auth.** There is one password, its bcrypt hash in `BOARD_PASSWORD_HASH`. Sessions live in Postgres, keyed by the
  sha256 of the cookie token. Each stores a fingerprint of the password hash, so a new hash ends every older session.
  Everything under `/api` needs a session except `/api/health` and `/api/auth`.
- **Exchange rates.** `fx_rates` stores AZN per 1 unit for each bulletin date. `syncRates` (`fx/store.ts`) tries
  valyuta.com first, because cbar.az resets connections from outside Azerbaijan and production runs abroad. If that
  fails it falls back to CBAR's XML. Nothing is written unless one source is complete. `createRateBook` converts minor
  units through AZN at the latest rate on or before the row's date, falling back to the earliest rate. With no rate at
  all it answers 503 `rates_missing`.
- **Jobs** (`server/src/jobs`) run on node-cron inside the API process, in `APP_TZ`: the rates sync at 10:15 and the net
  worth snapshot at 23:55. While no rate row exists, the sync also retries every 5 minutes. `BOARD_JOBS=off` turns all
  of them off.
- **Bills** have no job: the monthly checklist is computed when requested. Paying a bill inserts an expense that is
  unique on `(bill_id, bill_month)`. Unpaying deletes that expense.
- **Seeding.** `seedDefaults` adds the default categories and bills only on a first install, so renames survive. It
  always makes sure the system category "Unrecorded" exists, found by kind. Set balance records the difference as a
  `correction` in that category.

### Domain invariants (shared by server and web)

- **Money is integer minor units**: `bigint` columns with `mode: 'number'`. The API takes and returns decimal strings
  (`'12.50'`), converted with `toMinor` and `fromMinor` in `shared/src/money.ts`. Never use floats for money. Conversion
  rounds half away from zero.
- **The sign follows the account.** Expense, `to_crypto` and transfer-out are negative. Income, `from_crypto` and
  transfer-in are positive. A correction can be either. Balance = opening balance + Σ transactions.
- **Only `expense` rows count** toward spending, limits and left to spend. Transfers, crypto moves and corrections never do.
- **Currencies.** An account can be in AZN, USD, EUR, GEL, TRY, RUB or GBP. The display currency and limit currencies
  are only USD or AZN.
- **Dates and months** are `YYYY-MM-DD` and `YYYY-MM` strings, with arithmetic in UTC (`shared/src/dates.ts`). On the
  server, "today" is the date in `APP_TZ` and comes from the injected `Clock`, never `new Date()`. The web app
  hard-codes Asia/Baku (`web/src/lib/today.ts`).
- **Creates are idempotent.** They accept an optional client-generated UUID (`web/src/lib/newId.ts`). Repeating a request
  with the same id and body returns the stored row. The same id with a different body is 409 `id_conflict`.

### Web

- **API calls.** `api<T>()` in `web/src/lib/api.ts` throws `ApiError(status, code, issues)`. Any 401 except
  `invalid_password` sends the user to `/login`.
- **Queries.** Query keys and shared mutations live in `web/src/lib/queries.ts`. After any change that moves money,
  call `invalidateMoney(client)`, which reloads the board, accounts, transactions, spending and net worth. `useDay` and
  `useChecklist` opt out of `keepPreviousData` on purpose: another day's or month's data must never show in their place.
- **Pages.** Each page lives in `web/src/features/<page>/` with its own `hooks.ts` and test fixtures. The display
  currency is a context (`web/src/lib/currency.tsx`) saved in localStorage.
- **Component tests** run in Vitest with jsdom. `web/src/test-setup.ts` makes every test behave as if reduced motion is
  on, so tests never wait for animations.

### Visual design ("Caspian")

- The palette tokens are in `web/src/styles/theme.css`: `caspian`, `seaglass`, `pomegranate`, `saffron`, `ink`,
  `surface`. Saffron is never a text colour.
- Every amount gets the `num` utility for tabular figures. The category limit bars use the `woven` mask, and their
  knit-in is the only animation that plays on load.
- Every animation turns off under `prefers-reduced-motion`.
- Copy is sentence case, with no all-caps labels and the typographic apostrophe (’). An action keeps one name through
  its flow: "Add expense" → "Expense added", "Set balance", "Mark paid".

## Conventions

- Write TypeScript in every package. This is the owner's explicit choice for this project and overrides their global
  "JavaScript only" rule. Strings use single quotes.
- Git is local only: there is no remote, so never push. Commit messages are one plain sentence saying what changed and
  why (see `git log`), with no AI-attribution trailers.
