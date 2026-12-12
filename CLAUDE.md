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
npm test -w web -- src/modules/checklist -t '<test name>'  # a path and a test name
npm run e2e -w web -- e2e/checklist-date.spec.ts --project=webkit

npm run db:generate -w server      # after editing server/src/db/schema.ts: writes SQL to server/drizzle/
npm run db:migrate -w server
npm run seed -w server
npm run hash-password -w server -- 'password'   # for BOARD_PASSWORD_HASH; single-quote it in .env (it has $ signs)
npm run revoke-sessions -w server
npm run crypto:probe -w server -- <solana|ethereum> <address> [--record <dir>]   # reads one address live with the keys in .env

npx tsx web/scripts/check-contrast.ts   # text colours meet WCAG AA on every surface; saffron is never text
npx tsx web/scripts/check-font.ts       # the font has every Azerbaijani letter and tabular figures
```

There is no ESLint and no format script. Follow `.prettierrc.json`: single quotes, 120 columns.

- **Server tests** need `npm run db:up`. They use `TEST_DATABASE_URL`, which `server/test/global-setup.ts` creates and
  migrates. Test files run one at a time because they share one database.
- **e2e** uses its own database (`E2E_DATABASE_URL`, default `board_test_e2e`), which every spec resets. It runs the API
  on :4100 with `BOARD_JOBS=off` and fixture rates, and serves a production build of the web app on :5273. The crypto
  providers are a fixture server on :4200 (`server/scripts/crypto-stub.ts`): the API gets dummy keys and
  `HELIUS_RPC_URL`, `ALCHEMY_URL_TEMPLATE` and `LLAMA_URL` pointing at it, set in `web/playwright.config.ts` because
  shell variables win over a root `.env` that may hold real keys. The e2e config is `web/e2e/env.ts`.
- **Migrations**: Postgres cannot use a new enum value in the transaction that adds it. `0002` adds `'wallet'` to
  `account_type`, so no migration that can run in the same batch as `0002` may use that value. Every pending migration
  runs in one transaction, and a migration never uses an enum value it adds. `server/test/migrations.ts` tests one:
  `freshTestDatabase` makes a scratch database, `migrateThrough(db, '<tag>')` stops at a migration, the test inserts
  old-shape rows with raw SQL, and `runMigrations` applies the rest (see `server/test/checklist-migration.test.ts`).
- **Anything that empties tables** goes through `server/test/db-guard.ts`, which only allows a database whose name
  starts with `board_test` on localhost.

## Architecture

### Server

- **Dependencies are injected.** `createApp(deps)` (`server/src/app.ts`) takes
  `AppDeps = { db, clock, passwordHash, secureCookies, fetchImpl, env }`. Only `server/src/index.ts` wires real
  ones: it runs migrations, seeds and boots every module on every boot, then starts their jobs. The crypto module builds
  its own sync queue and providers from its env keys. Tests use `testDeps()` from `server/test/helpers.ts`: a fixed
  clock on `TEST_TODAY`, and a `fetchImpl` that throws on any call, and `testModules()`, the real registry with an inert
  crypto queue (or one the test passes in). Tests never touch the network. External clients take `fetchImpl` and are tested against fixtures in `server/test/fixtures/`.
- **Each domain folder** (`accounts`, `transactions`, `categories`, `auth`,
  `wallets`) exports a `xxxRouter(deps)` factory. `server/src/modules/crypto` holds the wallet routes (under `/api/crypto`), the
  Helius, Alchemy and DefiLlama clients, the token math (`units.ts`) and the sync queue (`sync.ts`). Pure logic lives in its own module for
  unit tests: `modules/expenses/bills/occurrence.ts`, `modules/checklist/dayview.ts`. `DbExecutor` (`accounts/service.ts`) is
  either the db or a transaction handle, so service functions compose inside `db.transaction`.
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
- **Jobs** (each module's `jobs`, started by `server/src/jobs`) run on node-cron inside the API process, in `APP_TZ`: the rates sync at 10:15, the net
  worth snapshot at 23:55, filling today's checklist from the templates at 00:05 (also at start), filling the new month's bill list at 00:05 on the 1st (also at start), the wallet sync every 6 hours and the token price refresh hourly. While no rate row exists,
  the rates sync also retries every 5 minutes. At startup the wallets that did not finish before the last restart are
  queued again. On every boot an archived wallet's waiting chains rest as `ok`, and with jobs off an active wallet's interrupted chains become errors. `BOARD_JOBS=off` turns all of these off, but adding or refreshing a wallet still syncs it, so with real
  keys in `.env` that makes live calls.
- **Lists and templates.** A day's to-do list (and later a month's bill list) is stored from templates by one toolkit:
  `shared/src/periods.ts`, `shared/src/schedules.ts` and `shared/src/notes.ts`, with `server/src/lists/ensure.ts` on
  the server. A module gives `ensurePeriod(store, key, today, mode)` a `PeriodListStore` (its candidates, and
  `insertMissing`, which is `ON CONFLICT DO NOTHING` on the unique index `(template item, period)`). A past period
  reads and stores nothing; the current one stores its missing rows on every read; a future one is only previewed on
  `'read'` and stored on `'act'`. The Checklist's version is `modules/checklist/lists.ts` (`checklistStore`,
  `ensureDay`); reads ensure too, so `BOARD_JOBS=off` still works. A future day shows its due template items as
  previews: `preview: true`, id `preview:<templateItemId>`, and acting on one (tick, delete) goes through
  `/api/checklist/days/:date/template-items/:templateItemId`, which stores the day first. Removing a templated to-do
  sets `dropped_at` (it is never added again, and Fill from template brings it back unticked); a one-off to-do is
  deleted. Templates (`/api/checklist/templates`, items under `template-items`) follow the conventions in
  `server/src/db/columns.ts`: `active_from` is null for off, else the first period it fills (creating joins the
  current period, switching on starts with the next one, a schedule change or a new item starts no earlier than that);
  `archived_at` hides a row unless `?all=1` and stops it filling, and a write to an archived parent answers 409
  `<thing>_archived`. Fill from template (`POST /api/checklist/days/:date/fill`) ignores the switch and the schedule.
- **Bills** are templates, and each month's list is stored in `month_bills` by the toolkit above: the job on the 1st
  at 00:05 (also at start) fills the new month, and reading the current month fills it too. A future month is only
  previewed (`preview:<billId>`) until a bill in it is paid, removed or added to. Paying a row inserts an expense
  linked to it and unique on it; unpaying deletes that expense. Removing a bill drops its row from one month (a
  one-off is deleted), and a paid row cannot be removed. Each month has a markdown note.
- **Wallet sync** runs one wallet at a time through `createSyncQueue`. A chain whose provider returns no new cursor
  ends in `error`; an archived wallet is skipped. Provider replies are untrusted: an unreadable item is skipped, and a
  reply that is not the expected shape is a `ProviderError`.
- **Seeding.** `seedDefaults` adds the default categories and bills only on a first install, so renames survive. It
  always makes sure the system category "Unrecorded" exists, found by kind. Set balance records the difference as a
  `correction` in that category.

### Domain invariants (shared by server and web)

- **Money is integer minor units**: `bigint` columns with `mode: 'number'`. The API takes and returns decimal strings
  (`'12.50'`), converted with `toMinor` and `fromMinor` in `shared/src/money.ts`. Never use floats for money. Conversion
  rounds half away from zero.
- **The sign follows the account.** Expense, `to_crypto` and transfer-out are negative. Income, `from_crypto` and
  transfer-in are positive. A correction can be either. Balance = opening balance + Σ transactions.
- **Token amounts are raw integer strings** (`numeric(78,0)`, Drizzle `mode: 'string'`) plus `decimals`, and all token
  math is BigInt (`server/src/modules/crypto/units.ts`). A USD value past `Number.MAX_SAFE_INTEGER` cents counts as unpriced.
- **Wallets count in net worth only through crypto** (`cryptoUsdMinor`), never as manual accounts. They have
  `type = 'wallet'`, which `/api/money/accounts` refuses; they are read and changed through `/api/crypto/wallets`.
- **The app never takes a private key or seed phrase.** `containsSecret` (`shared/src/modules/crypto/crypto.ts`) is checked in the
  address and the label, on the server and in the web forms. A secret is never echoed, stored or logged.
- **Only `expense` rows count** toward spending and limits. Transfers, crypto moves and corrections never do.
- **Currencies.** An account can be in AZN, USD, EUR, GEL, TRY, RUB or GBP. The display currency and limit currencies
  are only USD or AZN.
- **Dates and months** are `YYYY-MM-DD` and `YYYY-MM` strings, with arithmetic in UTC (`shared/src/dates.ts`). On the
  server, "today" is the date in `APP_TZ` and comes from the injected `Clock`, never `new Date()`. The web app
  hard-codes Asia/Baku (`web/src/lib/today.ts`).
- **A list is stored, never rebuilt.** Template changes (an edit, a switch, a new item, archiving) reach only periods
  that are not stored yet, and a past period is never filled. Before any template write the current period is stored
  from the template as it was. A stored row is a copy: later template edits never touch it.
- **Notes are markdown stored as typed** (at most 5000 characters, `NOTE_MAX_LENGTH`); nothing is converted on save.
  An empty body deletes the note. Home's note tile shows `noteExcerpt` (three plain-text lines, 160 characters).
- **Creates are idempotent.** They accept an optional client-generated UUID (`web/src/lib/newId.ts`). Repeating a request
  with the same id and body returns the stored row. The same id with a different body is 409 `id_conflict`.

### Web

- **API calls.** `api<T>()` in `web/src/lib/api.ts` throws `ApiError(status, code, issues)`. Any 401 except
  `invalid_password` sends the user to `/login`.
- **Queries.** Query keys and the cache helpers live in `web/src/lib/queries.ts`; each module's hooks live in its own
  `hooks.ts`. After any change that moves money,
  call `invalidateMoney(client)`, which reloads Home, accounts, transactions, spending and net worth. `useDay` and
  `useChecklist` opt out of `keepPreviousData` on purpose: another day's or month's data must never show in their place.
- **Modules.** Each module lives in `web/src/modules/<id>/`: `index.tsx` (its `WebModule`), its pages, `hooks.ts` and
  test fixtures. A module file imports another module only through that module's `public.ts` (`money/public`,
  `crypto/public`); `modules/contract.test.tsx` enforces it. The display currency is a context
  (`web/src/lib/currency.tsx`) saved in localStorage.
- **Notes and lists.** `Markdown` (`web/src/components/Markdown.tsx`) renders a note with react-markdown, GFM and
  `remark-breaks`: raw HTML is skipped, an address the URL transform clears becomes plain text, links open in a new tab
  with `rel="noopener noreferrer"`, an image is never loaded (it is a link named by its alt text), headings are two
  levels lower, task-list boxes are static glyphs, and wide tables and code scroll inside their own box.
  `NoteEditor` (`NoteEditor.tsx`) has `Write` and `Preview` tabs, opens on Preview when a note exists, and saves 600 ms
  after typing pauses, when the page is hidden or left, and on unmount; key it by the day. The Checklist's Templates
  pages (`modules/checklist/templates/`) and its day list share `ReorderList` (drag handle plus Move up and Move down
  buttons, the new order shown until the save settles), `Switch`, `ArchivedGroup` and `web/src/lib/schedule.ts`
  (`scheduleLabel`, `startsLabel`). A preview row is a `CheckRow` tagged `Preview` under a line saying what a preview
  is. `FillSheet` fills the day from a template; its toast comes from `useFillDay`, so it survives the sheet closing.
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
