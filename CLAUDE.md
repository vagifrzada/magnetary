# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

"Magnetary" (called Board before 2026-12-12): a private, desktop-first web app for the owner and their family (each person logs in and sees only their own data), (it still works on a phone) for money (manual bank/cash accounts, expenses, transfers,
monthly bills, category limits, crypto wallets, net worth in USD or AZN), days (a to-do list filled from templates and a
markdown note per day) and goals (for the week, the month and the year). It is an npm-workspaces monorepo:

- `src/shared/`: zod schemas, API types, money, date and period helpers, grouped per module in `src/shared/src/modules/<id>/`.
  It ships TypeScript source (no build step) and is used by the web app and the server's HTTP tests. The web build drops
  the schemas a page doesn't use (`sideEffects: false`, and `manualPureFunctions` in `src/web/vite.config.ts`), so what every
  page needs stays out of files whose schemas can't be dropped (`settingsView.ts` beside `settings.ts`). The server keeps its
  own copy of these rules in Rust (`src/server/src/shared/`, `src/server/src/schema.rs`, each module's schemas): change both.
- `src/server/`: the API in Rust (axum) on PostgreSQL 17 through sqlx, one folder per module in
  `src/server/src/modules/<id>/`. It was TypeScript (Express, Drizzle) until 2026-12-23.
- `src/web/`: React 19 SPA (Vite, Tailwind 4, Motion, TanStack Query, React Router), one folder per module in
  `src/web/src/modules/<id>/`.
- `src/desktop/`: the Mac app (Tauri 2, design `docs/superpowers/specs/2026-12-18-desktop-app-design.md`): a Rust
  shell around a desktop build of `src/web` (`dist-desktop/`), talking to the same server. See Desktop below.

The app has a sidebar on a desktop (1024 px and wider; `SideNav`; Add expense and Add income sit in its top bar) and a bottom nav on smaller screens: Home, Expenses, Checklist, Trading and More (Goals, Accounts, Transactions, Settings). On a desktop the sidebar also lists a module's sub-pages (`nav.children`: Expenses has Monthly bills, Analytics and All bills; Checklist has To-dos, Templates and Stats; Trading, above Goals, has Stats (the page it opens on), Calendar, Calculator, Review and Plan), Home has four tile columns, Analytics has two, a page's tabs and period switcher share one row (`SEGMENTED_CLASS`, `PeriodSwitcher`), a list sits above its note, and sheets open as centered dialogs (`useDesktop`, `src/web/src/lib/useMediaQuery.ts`). Everything clickable shows the pointer (`theme.css`). Privacy mode (the eye beside the currency switch, `src/web/src/lib/privacy.ts`, saved in localStorage) blurs every `num` element; a figure that is not money (a date, a count, goal progress) adds `num-public` to stay readable. Dark mode (the sun/moon beside the eye, `ThemeToggle`, and Settings → Appearance: System, Light or Dark) lives in `src/web/src/lib/theme.ts` (`useThemePreference`; saved to the user's settings on the server, with a localStorage copy `magnetary.theme` that the server's value overwrites when `me` loads; `'system'` follows the OS live); it sets `html[data-theme]`, and an inline script in `src/web/index.html` applies the copy before the first paint.
The design is `docs/superpowers/specs/2026-12-11-board-playground-design.md` ("Playground"), built in phases, each with
a plan in `docs/superpowers/plans/`. All four are built: phase 1 (the module contract, the look, the nav, Home and every
page restyled), phase 2 (checklist templates, previews of future days, Fill from template, markdown notes), phase 3
(stored month lists of bills, one-off bills, month notes, the bills pages and Analytics) and phase 4 (goals). The first
spec and plans (`2026-12-08-…`, crypto `2026-12-10-…`) are history. The whole app runs in Docker through one `docker-compose.yml`
(see Commands); deploying it to the owner's VPS is not started. **Where the work stands** (what is uncommitted, the
data that has no backup, how the owner likes to work): `docs/status.md`. Keep it current when the state changes.

## Commands

Node 22+ and Docker; to develop the server or run its tests also Rust (`brew install rustup && rustup default stable`;
the package scripts put rustup's folder on PATH themselves). Running the app needs no Rust: Docker compiles it. Settings come from the root `.env` (copy `.env.example`); variables already in the shell win.
`docker-compose.yml` has four services: `postgres`, `rustfs` (files behind the S3 API, volume `magnetary_files`, no port of its own but in `npm run db:up`, which adds `docker/dev.yml`), `server` (the `server` target of the root `Dockerfile`: one
Rust binary, `magnetary-server`, which migrates, seeds and starts its jobs on boot) and `web` (the `web` target: the built SPA on Caddy,
`docker/Caddyfile`, which passes `/api/` to `server`, and sends the `.br` and `.gz` files `src/web/scripts/precompress.mjs`
wrote beside the build's). A container's health is checked every second while it starts, then once a minute (`x-checked`):
each check starts a process, so a short interval keeps the Mac busy all day. Compose reads the same `.env`; `MAGNETARY_OWNER_EMAIL` and
`MAGNETARY_PASSWORD_HASH` set up the owner account while it has no password yet (see Auth), `WEB_PORT` changes the port. Rebuild with `npm run up` after a code change. The root `Makefile` wraps the commands below (`make` lists them: `make up`, `make down`, `make logs`, `make backup`, …).

```sh
npm run up                         # the whole app in Docker: Postgres, the API, Caddy with the web app on :7887
npm run down                       # stops it (the database volume stays)
npm run db:up                      # only Postgres 17 on 127.0.0.1:5433 (creates magnetary and magnetary_test) and RustFS on :7889
npm run dev                        # API on :4000 (cargo run, again on every change) + Vite on :5173, which proxies /api
npm test                           # shared (Vitest), then server (cargo test, then Vitest over HTTP), then web (Vitest)
npm run typecheck                  # tsc --noEmit for all three packages, and clippy on the server

npm run test:http -w src/server -- test/bills.test.ts      # one file of HTTP tests (builds the server first)
npm run test:unit -w src/server                            # the Rust unit tests alone
npm run format -w src/server                               # cargo fmt
npm test -w src/web -- src/modules/checklist -t '<test name>'  # a path and a test name

npm run db:migrate -w src/server
npm run seed -w src/server             # every user's missing defaults: the categories
npm run hash-password -w src/server -- 'password'   # for MAGNETARY_PASSWORD_HASH; single-quote it in .env (it has $ signs); this and the next two run in Docker
npm run set-password -w src/server -- <email> 'password'   # anyone's password (the way back in: nothing is ever emailed)
npm run revoke-sessions -w src/server [-- --user <email>]
npm run crypto:probe -w src/server -- <solana|ethereum> <address> [--record <dir>]   # reads one address live with the keys in .env
npm run llm:probe -w src/server -- "<question>" [--audio <file>]   # one chat turn with a tool and one JSON draft against the LLM_* model in .env

npm run desktop:dev                # the Mac app against the Docker app on :7887 (Vite on :5173 proxies /api there)
npm run desktop:build              # the universal Mac .dmg in src/desktop/src-tauri/target/universal-apple-darwin/release/bundle/dmg/
VITE_SERVER_URL=https://… npm run desktop:build   # a build that talks to another server (default http://localhost:7887)
make desktop-install               # build, then replace /Applications/Magnetary.app (the build folder's copy is removed)

npx tsx src/web/scripts/check-contrast.ts   # text colors meet WCAG AA on every surface; marks-only colors are never text
npx tsx src/web/scripts/check-font.ts       # the font has every Azerbaijani letter and tabular figures
```

There is no ESLint and no format script for TypeScript. Follow `.prettierrc.json`: single quotes, 120 columns.

- **Server tests** are two kinds. Unit tests sit beside the Rust code they test. Everything the API promises is tested over
  HTTP in TypeScript (`src/server/test/`, Vitest and supertest) against the real binary, built with the cargo feature
  `test-hooks` (`src/server/src/test_hooks.rs`, never in a release build): a request can carry a fixed clock, environment
  values and fakes for outbound calls, and `/__test/…` runs a job, a boot or a wallet sync. They need `npm run db:up`.
  `src/server/test/global-setup.ts` gives each worker its own database (`TEST_DATABASE_URL` plus `_1`, `_2`, …) and its own
  server on it, and a run holds a Postgres advisory lock (`lockTestDatabase`), so a second run started meanwhile waits
  instead of emptying tables under the first. The tests read and set up rows through Drizzle tables in
  `src/server/test/support/schema.ts`; keep them equal to the migrations.
- **Migrations** are hand-written SQL in `src/server/migrations/`, one numbered file each plus an entry in
  `journal.json` (its `when` must be later than the one before), built into the binary. What has run is in
  `drizzle.__drizzle_migrations`, the table the TypeScript server used, so the owner's database carried on. Every pending
  migration runs in one transaction, and Postgres cannot use a new enum value in the transaction that adds it: `0002` adds
  `'wallet'` to `account_type` and `0025` adds `'both'` to `category_kind`, so no migration that can run in the same batch
  as either may use that value. `src/server/test/migrations.ts` tests a data migration: `freshTestDatabase` empties a scratch
  database, `migrateThrough(db, '<tag>')` stops at a migration, the test inserts old-shape rows with raw SQL, and
  `runMigrations` applies the rest (see `src/server/test/checklist-migration.test.ts`).
- **Anything that empties tables** goes through `src/server/test/db-guard.ts`, which only allows a database whose name
  starts with `magnetary_test` on localhost.

## Architecture

### Modules

Every feature is a module: money, checklist, expenses, crypto, goals, trading, quotes, weather, llm and home. The ids are kebab-case, unique and never
`auth` or `health`; they are also the API path (`/api/<id>`) and the folder name on the server, in `src/shared/` and on the
web (with `_` for `-` in Rust). Each module has a server half and a web half, and neither registry changes when a module
is added beyond one line.

| Module      | API              | What it owns                                                                                               |
| ----------- | ---------------- | ---------------------------------------------------------------------------------------------------------- |
| `money`     | `/api/money`     | accounts, categories and limits, transactions, transfers, crypto moves, exchange rates, net worth          |
| `checklist` | `/api/checklist` | the to-dos and the note of each day, checklist templates (`/templates`) and the stats (`/stats`)            |
| `expenses`  | `/api/expenses`  | bills (templates) and each month's stored list of them, one-off bills, month notes, spending and analytics |
| `crypto`    | `/api/crypto`    | wallets, their sync and token prices                                                                       |
| `goals`     | `/api/goals`     | goals for a week, a month or a year, with their progress, and their Home tile                              |
| `trading`   | `/api/trading`   | crypto futures results day by day: the calendar, the stats, the position calculator, its saved setups and reading a chart's screenshot, the assistant's reviews, the days' notes and the plan, and the Home tile |
| `quotes`    | (no router)      | a quote a day on Home from ZenQuotes (`/api/today`, only `q` and `a`), stored in `daily_quotes`                  |
| `weather`   | `/api/weather`   | the weather on Home from Open-Meteo (free, no key) for the user's city, and the city search (`/places?q=`)  |
| `llm`       | `/api/llm`       | the assistant: each person's monthly use (`llm_usage`), the gate every feature passes, `GET /status`        |
| `home`      | `/api/home`      | `GET /api/home?currency=USD\|AZN`: every module's tile in one answer, and the clock tile (`home-clock`)     |

Auth (`/api/auth`), the user's own profile (`/api/account`), the family admin (`/api/admin`) and `/api/health` belong
to the app (`src/server/src/auth/`). An old path (`/api/accounts`, `/api/wallets`, …) answers 404
`not_found`.

### Server

- **The server contract** is `ServerModule { id, router, seed_user, on_boot, jobs, tiles }` in
  `src/server/src/modules/mod.rs`; each module exports one as `MODULE`. The registry is `MODULES` in the same file, and its
  order is seed, boot and job order (the web lays out Home's tiles by each tile's `order`): money before expenses (a user's
  categories exist before anything of expenses runs), `home` last (it reads every other module's tiles). `app.rs` mounts
  each router at `/api/<id>` behind the session check, `seed_all_users` runs every active user's `seed_user` and
  `boot_modules` the boot hooks, one module at a time, `seed_new_user` runs every `seed_user` when someone joins, and
  `src/server/src/jobs.rs` runs the jobs. The unit tests in `modules/mod.rs` enforce the contract: ids, tile ids, cron lines,
  table ownership and that only `src/llm/` names a provider.
- **Paths** are taken with a slash at the end or in capitals too (`usual_path` in `app.rs`, before routing; a one-time
  link's token keeps its case), and `OPTIONS` answers with a path's methods. A body must arrive within a minute (408
  `timeout`), and a stop waits at most 8 seconds for requests under way.
- **Every handler, job and tile gets `Deps`** (`src/server/src/deps.rs`): the pool, the app's clock, outbound HTTP, the
  environment, the model (None without `LLM_PROVIDER`), the file storage (None without `S3_ENDPOINT`), the login counters and the crypto runtime (sync queue and prices).
  `main.rs` wires it: it runs the migrations, `bootstrap_owner`, `seed_all_users` and `boot_modules` on every boot, then
  starts the jobs. The binary also has the owner's tools (`magnetary-server help`). Services take a connection
  (`&mut Conn`, a pooled one or a transaction's), so they compose inside a transaction; never take a second connection from
  the pool while holding one. Outbound calls go through `deps.http` and need a timeout. The HTTP tests use `testDeps()` from
  `src/server/test/helpers.ts`: a fixed clock on `TEST_TODAY`, and a `fetchImpl` that throws on any call; `testScope(email =
  TEST_EMAIL)` (finds or creates that user with its defaults; TEST_EMAIL is the admin), `testUser(db, {...})` and
  `loggedInAgent(app, email)`; `createApp(deps, fakes)` and `runJob` are in `test/support/app.ts`. Tests never touch the
  network; replies of outside services are fixtures in `src/server/test/fixtures/`, which the unit tests use too.
- **Each module folder** holds its routes, its services and, when another module needs it, its `public.rs`. Pure logic
  lives in its own file for unit tests: `checklist/day_view.rs`, `checklist/stats.rs`, `expenses/charts.rs`, and
  `occurrence_in` in `src/server/src/shared/schedules.rs`. `src/server/src/modules/crypto` has the Alchemy clients (Solana and
  EVM, one key) and the DefiLlama client, the token math (`units.rs`), the sync (`sync.rs`) and its queue (`queue.rs`).
- **Live updates.** `GET /api/live` (`src/server/src/live.rs`) is a stream (server-sent events) that sends a person's
  change number: `note_change`, around every module's routes, counts each write that worked (not the `QUIET` ones, the
  drafts and a chart's reading), tells that person's open devices and puts the number in the answer
  (`X-Magnetary-Version`). Only the number goes out, never data. The counter is in memory and starts at the time of day,
  so a restart is a new number. A heartbeat goes every 10 seconds; a stream ends after 30 minutes and when the server
  stops. What a job changes sends nothing. The settings are not part of it.
- **Reads stay small as the history grows.** A day reads only the rows it can show (`day_for`), never every day before it,
  and Home reads the exchange rates once for all its tiles: a tile takes them from `ctx.rates(&mut conn)`, not
  `load_rate_book`. `load_streak_input` leaves out what the streak tile never reads. The indexes behind this are in `0033`.
- **SQL is written by hand** with sqlx and bound values. Text put together from constants (column lists) goes through the
  `sql!` macro; a value never does. Dates, enums and `numeric` are read as `::text`, `sum()` is cast to `bigint`.
- **Every personal row belongs to a user** (`user_id`, cascade on delete).
  Only `fx_rates`, `token_meta`, `crypto_day_prices`, `daily_quotes`, `weather_reports`, `users`, `sessions` and
  `auth_links` are shared; `src/server/test/tables.test.ts` fails on any other table without a non-null `user_id`.
  Keys that were app-wide are per user (`categories (user_id, name)`, `day_notes`, `month_notes` and
  `networth_snapshots` keyed by `(user_id, …)`, `token_modes (user_id, chain, token)`, wallets `(user_id, family,
  address)`), and every id a request can carry is a composite foreign key `(x_id, user_id)` onto its parent's
  `unique (id, user_id)`, so a row can never point at another user's (`ON DELETE SET NULL (account_id)` keeps
  `user_id`). A service that touches a personal table takes a `Scope { user_id, clock }`
  (`src/server/src/scope.rs`) beside the connection: a handler takes it as an argument (`scope: Scope`), jobs get one per user
  from `for_each_user(deps, label, work)`; every read, update and delete has `user_id = $n` and every insert sets it.
  Another user's row reads exactly like an unknown id (same status and code, never 403);
  `src/server/test/isolation.test.ts` checks it for every module. Shared-table functions (rates, quotes, weather, token
  prices) take no scope. `TileContext` carries the scope, the user's settings and the time zone in effect. The scope's
  clock is in the user's time zone, so "today" is each person's own.
- **A module reaches another only through its `public.rs`** (its other files are private, so the compiler checks it).
  Money's exports are the account, rate, net worth, transaction, bill payment, expense and income reads; crypto exports what
  the wallets are worth; llm exports `scoped_llm`. Only the owning module's SQL names its tables; the recorded exceptions
  are crypto reading and writing money's `accounts` (a wallet is an `accounts` row of type `wallet`) and money counting and
  moving `bills` and `month_bills` when a category is deleted. Bill payments are money's `transactions` rows (see below).
  A test in `modules/mod.rs` holds the list of tables and fails on any other use, so add a new table there.
- **Validation and errors.** Handlers call `body.parse(&SCHEMA)?` or `query.parse(…)?` with schemas built from
  `src/server/src/schema.rs`, which answers the same `issues` as zod does for the twin schema in `src/shared` (the web maps
  their messages). Handlers return `Res<Response>`, and `ApiError` (`src/server/src/errors.rs`) becomes the answer. A failed
  parse is 400
  `{ error: 'validation', issues }`. `ApiError::new(status, code)`, with details or not, becomes `{ error: code, details }`. The codes
  are snake_case strings that the web app matches on (`id_conflict`, `account_archived`, `rates_missing`, …).
- **Auth.** Each person is a `users` row (`src/server/src/auth/users.rs`): email (unique, stored lowercased; the login name,
  nothing is ever emailed), name, bcrypt `password_hash`, role `admin` (the owner) or `member`, `disabled_at`.
  `POST /api/auth/login { email, password }` answers 401 `invalid_credentials` for an unknown email, a wrong password or
  a turned-off user alike (an unknown email still runs one bcrypt compare), limited to 5 failures per IP and 10 per
  email in 15 minutes. Sessions live in Postgres, keyed by the sha256 of the cookie token, one per login, tied to the
  user, with its `user_agent` and `last_used_at` (bumped at most hourly); `requireAuth` sets
  `req.auth = { userId, sessionId, role, timeZone }`, and a turned-off user's sessions stop working at once. The Mac
  app logs in with the header `X-Magnetary-Client: desktop` and gets `200 { token }` instead of the cookie, then sends
  `Authorization: Bearer <token>` (`src/server/src/auth/sessions.rs` reads the header first, then the cookie); a bearer
  session's expiry slides to 90 days from its last use (moved with the hourly `last_used_at` bump), a cookie session
  keeps 90 days from login. `app.rs` answers CORS only for `tauri://localhost` and
  `http(s)://tauri.localhost`, without credentials; the device list names the app `Magnetary` from its user agent.
  `GET /api/auth/me` answers `MeView = { user, llm, settings, timeZone, defaults }` (`llm = { available, audio }` from `deps.llm`: the server has a model, and it hears audio); `GET /api/account/sessions` gives each device's `browser` and `system` so the web names it in either language. Family members join through one-time links (`auth_links`, token kept as
  sha256): the admin's `POST /api/admin/invites` (7 days) and `POST /api/admin/users/:id/reset-link` (24 hours, only
  the newest works) answer `{ path }`; `GET /api/auth/links/:token`, `POST /api/auth/join` (creates a member, runs
  `seed_new_user`, logs in; 409 `email_taken`) and `POST /api/auth/reset` (ends all their sessions) use them, 410
  `link_expired` otherwise. `/api/admin` (403 `forbidden` for members) also lists the family and turns people off
  (`PATCH /users/:id { disabled }`, never yourself: 409 `cannot_disable_self`); it never shows anyone's data.
  `/api/account` is your own: `PATCH /profile { name?, email? }` (409 `email_taken`), `POST /password { current,
  next }` (400 `wrong_password`, 429 `too_many_attempts` after 5 wrong in 15 minutes; ends every other session),
  `GET /sessions` (each browser, read from its user agent, last used, `current`), `DELETE /sessions/:id` (409
  `current_session` for this one) and `DELETE /sessions` (all but this one), `GET`/`PATCH /settings` and `POST /locate { timeZone }` (the web app sends it on every load: the device's zone becomes the user's, and while `weatherAuto` is on the city of the request's IP, found by ipwho.is in `src/server/src/auth/locate.rs` and cached per IP, becomes `weather`; a private IP, as in local Docker, asks for the server's own address; the client's IP is the last address in `X-Forwarded-For`, which Caddy sets).
  **Settings** are one jsonb row per user (`user_settings`), read through `read_settings`
  (`src/server/src/shared/settings.rs` and its twin `src/shared/src/settings.ts`: a bad or missing key falls back to its default, so a new setting never needs a migration)
  and patched key by key (`SettingsPatch`, merged in SQL): `currency`, `theme`, `locale` (`'en'` or `'az'`), `timeZone` (null: `APP_TZ`), `weather`
  (`{ name, latitude, longitude, timeZone }`, null: the `WEATHER_*` place), `weatherAuto` (true: `weather` follows the IP; false: the user picked a city), `home { hidden, order }` (Home skips a
  hidden tile's provider), `llm { enabled, expenses, screenshots, reviews }` (the assistant's switch, off by default, and one per feature, on by default) and `tickers` (the ones added by hand in the position calculator). The migration that added users (`0020_users`) made one admin
  with an empty password and gave it every existing row; `bootstrap_owner` fills it at boot from
  `MAGNETARY_OWNER_EMAIL`, `MAGNETARY_OWNER_NAME` and `MAGNETARY_PASSWORD_HASH` (and refuses to boot without them while
  it is empty); after that the env is not read. Everything under `/api` needs a session except `/api/health` and
  `/api/auth`.
- **Exchange rates.** `fx_rates` stores AZN per 1 unit for each bulletin date. `sync_rates`
  (`src/server/src/modules/money/fx/mod.rs`) tries valyuta.com first, because cbar.az resets connections from outside
  Azerbaijan and production runs abroad. If that fails it falls back to CBAR's XML. Nothing is written unless one source
  is complete. `RateBook` (`fx/ratebook.rs`) converts minor units through AZN at the latest rate on or before the
  row's date, falling back to the earliest rate. With no rate at all it answers 503 `rates_missing`.
- **Seeds** are each module's `seed_user` hooks (per user), run on every boot and by
  `npm run seed -w src/server`, and when someone joins; they are safe to repeat. Money's `seed_user` adds
  the default categories only while that user has no expense or income category, so renames survive, and always makes
  sure their system category "Unrecorded" exists, found by kind. Set balance records the difference as a `correction`
  in that category. There are no default bills.
- **Boot hooks** (`on_boot`) run on every boot whatever `MAGNETARY_JOBS` says. Crypto's settles the chains a restart left
  `queued` or `syncing`: an archived wallet's rest as `ok`, and with jobs off an active wallet's become errors.
- **Jobs** (each module's `jobs`, `JobSpec { name, cron, run, at_start }`) run inside
  the API process on the cron matcher in `jobs.rs`, in `APP_TZ`; a job over personal data runs often and acts by each user's own clock; `at_start` catches up a run the server missed while it was down. A job over personal data runs once per
  active user through `for_each_user` (one user's failure is logged and the rest go on). Money: the rates sync at
  10:15 (and at start when today has no rate row), a retry every 5 minutes while no rate row exists at all, and each
  user's net worth snapshot (checked every 5 minutes: once their clock reads 23:55 and they have none for their today).
  Checklist: filling each user's today from their templates every 15 minutes (and at start). Expenses: filling each
  user's month's bill list every 15 minutes (and at start); both are idempotent. Quotes: ZenQuotes' quote of the day at 00:05 (and at start when today has none), and a retry every 30 minutes that calls
  ZenQuotes only while today has no row; the tile only reads the table, never ZenQuotes. Weather: Open-Meteo's forecast for
  every distinct place (the `WEATHER_LATITUDE`/`WEATHER_LONGITUDE` default, `WEATHER_PLACE` naming it, Baku when unset,
  plus each active user's city, asked in the place's own zone) every 30 minutes and at start, upserted per place; the
  tile reads the table (`stale` past 3 hours) and fetches only a just-picked city with nothing stored yet. The city
  search is Open-Meteo's geocoding (`weather/geocoding.rs`, 502 `weather_unavailable`). Crypto: the wallet sync every 6 hours (at start it queues
  the wallets that did not finish before the last restart) and the token price refresh hourly. `MAGNETARY_JOBS=off` turns
  all of these off, but adding or refreshing a wallet still syncs it, so with real keys in `.env` that makes live calls.
- **Lists and templates.** A day's to-do list and a month's bill list are stored from templates by one toolkit:
  `periods`, `schedules` and `notes` in `src/shared/src/` and in `src/server/src/shared/`, with `src/server/src/lists.rs` on
  the server. A module gives `ensure_period(conn, store, key, today, mode)` a `PeriodListStore` (its candidates, and
  `insert_missing`, which is `ON CONFLICT DO NOTHING` on the unique index `(template item, period)`). A past period
  reads and stores nothing; the current one stores its missing rows on every read; a future one is only previewed on
  `Read` and stored on `Act`. Reads ensure too, so `MAGNETARY_JOBS=off` still works. Templates and bills share
  two columns: `active_from` is null for off, else the first period it fills (creating joins the current
  period, switching on starts with the next one, a schedule change or a new item starts no earlier than that);
  `archived_at` hides a row unless `?all=1` and stops it filling, and a write to an archived parent answers 409
  `<thing>_archived`.
- **Checklist days** use `modules/checklist/lists.rs`. One exception to a past day never being filled: a change to a
  template's to-do on a day with no template row, up to 30 days back, stores that day first (`ensure_late_day`), as a
  phone that was offline sends it after the laptop slept through the day. A future day shows its due
  template items as previews: `preview: true`, id `preview:<templateItemId>`, and acting on one (tick, delete) goes
  through `/api/checklist/days/:date/template-items/:templateItemId`, which stores the day first. Removing a templated
  to-do sets `dropped_at` (it is never added again, and Fill from template brings it back unticked); a one-off to-do is
  deleted. Archive checklist (`POST /api/checklist/days/:date/archive`, `archive_day`; migration `0026`) sets
  `archived_for` to that date on every to-do the day shows, carried ones included: an archived row is on no day, in no
  tile and carries nowhere, still counts as stored (the template never adds it again; Fill from template brings its
  own back), and `GET /days/:date` lists it under `archived`. `POST …/restore` (`restore_day`) brings them back with
  their ticks; `DELETE …/archived` (`delete_archived`) deletes them for good as the trash would (templated rows dropped,
  one-offs deleted); templates and other days are untouched. A to-do and a template item carry `subItems` (jsonb), a tree at most
  `MAX_SUB_DEPTH` (2) levels under the to-do and 30 per list (`src/shared/src/modules/checklist/subItems.ts`; a template
  item saved before nesting holds plain strings, which `sub_items.rs` reads). Ticking the to-do ticks them all, a
  patch with `sub` (an index, or a path like `[0, 1]`) ticks that sub-item and everything under it, a sub-item with
  sub-items is done exactly while all of them are (up to the to-do), and replacing the list keeps the tick of a
  sub-item whose text stays among its siblings. Templates live under `/api/checklist/templates` (their items under `/template-items`). A template is archived or
  deleted; an item is only deleted. `DELETE` sets `deleted_at` (migration `0017`): the row leaves every list and fill,
  while the days' stored copies keep their link, so they still act as templated to-dos (never carried over). Schedule kind `'none'`
  never fills a day. Fill from template (`POST /api/checklist/days/:date/fill`) ignores the switch and the schedule.
- **Bills** are templates (`/api/expenses/bills`), and each month's list is stored in `month_bills` by the toolkit
  above (`modules/expenses/lists.rs`): the job on the 1st fills the new month, and reading the current month
  fills it too. `GET /api/expenses/months/:month` gives the month's bills and its markdown note. A future month is only
  previewed (`preview:<billId>`) until a bill in it is paid, removed or added to. Paying a row inserts an expense
  (dated the day it is paid; only a row of a month that has ended keeps its due date) through money's
  `insert_transaction`, linked to the row and unique on it; unpaying deletes that expense
  (`delete_month_bill_payment`). Removing a bill drops its row from one month (a one-off bill is deleted), and a paid row
  cannot be removed. Inside its transaction, `patch_bill` brings the change to the bill's unpaid, not-dropped rows in
  stored months after the current one (`follow_bill_in_later_months`): new name, amount, currency, category, account and
  due date, or the row is deleted when the bill is switched off, archived or rescheduled out of that month (the month it
  now falls in gets it when that month is stored).
- **Bills without an amount.** A bill's and a month row's `amount_minor` may be null (migration `0016`): the amount
  changes from month to month (utilities). The forms leave Amount empty for it and lists show "Varies"; paying such a
  row needs the amount (400 `amount_required` without one), and until it is paid it adds nothing to the bills tile,
  the limits or All bills' monthly totals.
- **Analytics.** `GET /api/expenses/analytics?month=&currency=` answers all seven charts of one month in one call,
  built by the pure functions in `modules/expenses/charts.rs`; Home's pace and spent tiles use the same ones,
  so they always agree with Analytics.
- **Checklist stats** (design `docs/superpowers/specs/2026-12-21-checklist-stats-design.md`; its counting rules are the
  contract). `day_items.completed_at` (migration `0028`) is the moment a to-do became done: `patch_day_item` sets it from
  `scope.now()` when `completed_on` goes from null to a date and clears it with it (rows ticked before have
  none). `GET /api/checklist/stats?kind=week|month|year&period=` answers `ChecklistStatsView`, built by the pure
  `checklist_stats` in `modules/checklist/stats.rs` from what `stats_input.rs` loads ( every template, item and
  day row of the user, moments read as days and minutes by the scope's clock); the Home tile
  `checklist-streak` uses `streak_tile` on the same input, so they agree. A habit is a template item, due on its
  template's schedule (`none`: every day) from the day of its first row until its item or template is deleted or
  archived; a day with a live row is due too. A due day is done (ticked; removed or archived rows too), rest (removed
  from the day or archived, not ticked: excused, never breaks a streak), partial (leaf sub-items ticked / all) or miss
  (nothing ticked, or for a `none` template no row: never opened); a scheduled template's day with no row is not due
  (the job fills every day it is on, so it was off or archived; no history of either is stored); today counts only
  once done. Longest streak on the page is today's, from `streak_tile`, whatever period is shown. A day's score is its own live rows by credit
  plus one-offs carried in and ticked on it (a carried one-off never counts on the days it only waited); a day with
  nothing counted has no score. Tick times count only ticks made on the day they count for. A deleted habit with no
  counted day in the period is left out. Tested in `stats.rs`.
- **Goals** live in the `goals` module (`src/server/src/modules/goals`, `/api/goals`), one row per goal, keyed by its kind
  (`week`, `month` or `year`) and period key (`2026-W50`, `2026-12`, `2026`, from `src/shared/src/periods.ts`). Target and
  progress are decimals kept as integer hundredths, and go over the API as decimal strings. A progress update that
  takes the goal from below its target to the target or past it ticks it. Move copies an unfinished goal into the next
  period once, as `moved_from` is unique, and answers the existing copy if there is one. Archiving sets `archived_at`;
  lists leave archived goals out unless asked with `all=1`. The Home tile `goals-week`
  (`src/server/src/modules/goals/tiles.rs`) gives this week's ticked count and the unfinished goal with a target that is
  furthest along this week, this month or this year; a tie goes to the week, then the month, then the year, then the
  goal's position.
- **Trading** (design `docs/superpowers/specs/2026-12-23-trading-design.md`; its counting rules are the contract, tested
  in `modules/trading/stats.rs`). A journal of crypto futures results in USD cents (tables `trades`, `trading_notes`,
  `trading_plans`, migration `0029`): it never writes a transaction and never touches an account or net worth. One row of
  `trades` is a trade (coin and side, maybe margin and leverage) or a whole day's result (neither); every figure uses
  net = result − fee, and a whole day counts as one result everywhere but by coin and by side. A coin is stored as its
  base (`base_coin`, twin of `baseCoin` in shared: `BTC/USDT:USDT` is `BTC`). `GET /months/:month` answers a whole
  calendar month at once, `GET /stats?kind=month|year|all&period=` the rest; totals are summed in USD and converted once
  at today's rate (`shown_in`; zero needs no rate), while a trade's own row stays in USD. A result after the person's
  today is 400 `future_date`. The plan (`PUT /plan`) holds the capital, the month's target and the daily loss limit,
  each may be null. The limit is a share of the balance (`dayRiskPercent`, `trading_plans.day_risk_bp` in hundredths of a
  percent, migration `0035`) or a fixed `dayLossLimit`, never both; a share is taken of the balance each day opens with
  (`Plan::loss_limits`), so the day's own results never move its limit, and it is none while that balance is unknown or not
  above zero. The month answers today's limit as `plan.dayLossLimitMinor` and `risk { limitMinor, leftMinor }`, and each
  day's as `lossLimitMinor`. The balance (`balance.rs`) is where it starts plus every result: the plan's capital, until `PUT /balance`
  sets what the exchange shows and stores the start in `trading_plans.balance_start_minor` (migration `0034`), so a deposit
  never counts as profit. `GET /months/:month` carries it as `balance`, with the net of the week, month and year today is in.
  No exchange sync: it would need a stored API key.
- **Images on trades** (`modules/trading/images.rs`, migrations `0030` and `0031`): an image is sent before its trade is
  saved. `PUT /api/trading/images/:id` takes the file itself as the body (PNG, JPEG or WebP by its first bytes, 415
  `image_type`; 10 MB, 413 `image_too_large`; the same file under the same id again is 200), and `imageIds` in a trade's
  create or patch is the whole list of its images (at most 10), set in the same transaction (`set_images`): one that is
  not `stored` (its file is in the bucket) or is on another trade is 400 `unknown_image` and nothing is saved, and one
  left out is deleted. `GET /api/trading/images/:id` reads one that a trade has. A row of `trade_images` without a
  `trade_id` is not in use (not saved yet, upload failed, trade deleted): `clear_unused` deletes the file, then the row, at
  once after a trade lets go of it and hourly for rows over a day old, so no file is forgotten when the storage was down.
- **Setups** (`modules/trading/setups.rs`, migration `0032`): a position kept from the web's calculator. `trading_setups`
  holds only what was typed (`inputs`) and the costs it was worked out with (`costs`, the balance in effect included), both
  jsonb checked by `SetupCreate`; the server never does the calculator's math, and the page works a setup's figures out
  again. `GET`, `POST` (idempotent by id) and `DELETE /api/trading/setups` (all of them), `DELETE /setups/:id`.
- **A chart's screenshot** (`modules/trading/screenshot.rs`, design `docs/superpowers/specs/2026-12-29-trading-ai-design.md`):
  `POST /api/trading/screenshots` takes the picture as the body and answers `ScreenshotView { side, entry, stop, targets }`
  through `scoped_llm`; nothing is stored. A price that is not printed is null, never guessed; `clean` lets the prices
  decide the side and drops a target on the wrong side of the entry.
- **Reviews** (`modules/trading/review.rs`, migration `0036`): `GET` and `POST /api/trading/reviews?kind=day|week|month|year&period=&currency=`
  answer the period's summary and its last review (`trading_reviews`, one per period; `POST` makes it anew, 409
  `nothing_to_review` without a result). The model gets the totals already added up, at most the latest 500 results under
  numbers, and the notes; it is told to write no amounts, and every point must name results (one that names none that was
  sent is dropped), from which the server works out its figure on each read. `basis` is a hash of what was sent and the
  language, so `outdated` says that something changed since. It takes 10 to 30 seconds, as thinking is left on: without
  it DeepSeek answered in 3 but got facts wrong.
- **Files** go through `deps.storage` (`src/server/src/storage.rs`): `put`, `get` and `delete` on one private bucket of an
  S3 service, with signed addresses from `rusty-s3` sent by `deps.http`; any failure is 503 `storage_unavailable`. The
  browser never talks to the bucket: files pass through the API, which checks whose they are. The service is only `S3_*`
  in the environment: compose points it at its own `rustfs`, and Cloudflare R2 is the same keys in `.env` (see
  `.env.example`; files already stored must be copied over, for example with rclone). The bucket is made on the first
  upload when it is missing (an R2 key that can't make buckets needs it made by hand). In the HTTP tests
  `fakeBucket()` (`test/support/bucket.ts`) stands in for it.
- **Home tiles.** A module lists `tiles` (`TileProvider { id, load(deps, ctx) }`); the home module asks every provider
  at once and answers `HomeView { today, currency, tiles }`, each `TileResult` either `{ ok: true, data }` or
  `{ ok: false, error }`. A provider that fails with a coded `ApiError` gives that code as the error (`rates_missing`), one that
  takes over 5 seconds gives `timeout`, anything else is logged and gives `failed`. One failing tile never fails Home.
  The tile ids and data types are in `src/shared/src/modules/<id>/tiles.ts`, and `TILE_IDS` (`src/shared/src/modules/index.ts`)
  lists them all: `money-net-worth`, `checklist-greeting`, `checklist-today`, `checklist-note`, `checklist-streak`, `expenses-bills`,
  `expenses-pace`, `expenses-spent`, `crypto-wallets`, `goals-week`, `trading-month`, `quotes-today`, `home-clock`, `weather-now`. Both registries are tested against it.
- **Wallet insights** (`GET /api/crypto/wallets/:id/insights?currency=`, `modules/crypto/insights.rs`): per-token
  results that sum to the wallet ROI (sold-out tokens included), worth over time (holdings walked back from today's,
  priced per day from DefiLlama and cached in `crypto_day_prices`, nulls too; the nearest transfer's price when none,
  which sets `worthEstimated`; at most 90 points on an epoch-fixed grid), 12 months of money in and out, and up to 100
  activity rows. Money is converted at today's rate, like the wallet header. `Clock::day_of` gives a moment's app-zone date.
- **Wallet sync** runs one wallet at a time through `SyncQueue` (`queue.rs`). A chain whose provider returns no new cursor
  ends in `error`; an archived wallet is skipped. Provider replies are untrusted: an unreadable item is skipped, and a
  reply that is not the expected shape is a `CryptoError::Provider`.
- **The LLM wrapper** (`src/server/src/llm/`, design `docs/superpowers/specs/2026-12-20-llm-design.md`) is our own
  code, with no LLM library: `config.rs` reads `LLM_PROVIDER` (`gemini` | `openai-compatible`; empty:
  no model, every assistant feature hidden), `LLM_MODEL`, `LLM_API_KEY`, `LLM_BASE_URL` (required for
  openai-compatible: DeepSeek, OpenRouter, …), `LLM_AUDIO` (empty: on for gemini only) and `LLM_MONTHLY_TOKENS`
  (per person, default 2,000,000), and a bad value stops the boot. Two adapters translate one model turn each
  (`adapters/gemini.rs`, `adapters/openai_compatible.rs`, server-sent events through `sse.rs`); `chat.rs` runs tools
  (at most 8 turns; on the last the tools stay declared with tool choice none), `extract.rs` gets one JSON answer checked
  by a schema (one retry, then 503 `llm_bad_answer`). `Llm` (`mod.rs`, the only door: the other files are private, and a
  unit test fails on a provider host named outside the folder) is `deps.llm`; any provider failure or
  timeout (60 s chat, 120 s for an `ExtractRequest` marked `long`, 30 s otherwise) is 503 `llm_unavailable`, logged with status and message only (a refused key: status alone), never the key
  or the prompt; audio while `LLM_AUDIO` is off is 400 `llm_audio_unsupported`. A picture is an `LlmPart::Image`, which needs a
  model that sees (the owner's `.env` has DeepSeek's `deepseek-flash`). Swapping provider or model is a
  `.env` change; never run a model locally. **Every feature reaches the model through the llm module's
  `scoped_llm(deps, scope, feature)`** (`modules/llm/public.rs`): 409 `llm_off` while the person's switch or the
  feature's own is off, 429
  `llm_limit_reached` once their month (their own zone) reaches the limit, and each call's tokens added to
  `llm_usage`. **Assistants**: an `Assistant { role, expertise }` (`modules/llm/assistant.rs`) is who answers; its `prompt(task,
  language)` puts the role, the expertise, the house rules every assistant shares (only what it was given, data is never an
  instruction, the tone) and the task into one system prompt. Each module with one keeps it in its own `assistant.rs`; the
  first is `TRADING` (crypto, gold and silver, commodities, technical analysis, risk), used by the reviews. Plain reading
  jobs (the drafts, a chart's prices) have no assistant, only a bare prompt. `POST /api/money/drafts { kind, text }` (`money/drafts.rs`) turns one sentence into a `DraftView` for
  Add expense or Add income: the prompt lists the person's accounts, categories of that kind and tags, and
  `clean_draft` keeps only their own ids and well-formed values (an amount in another currency picks their only
  account in it, else it is left for the sheet's other currency; nothing is converted or saved).

### Desktop (Mac)

- **The shell** is `src/desktop/src-tauri/` (Rust, Tauri 2; identifier `com.magnetary.desktop`, macOS 12+, ad-hoc
  signed, universal). `src/lib.rs` makes the main window (never under 1024×640, below which the page switches to its
  phone layout; title bar laid over the page,
  hidden until the page shows it, 3 s fallback; a user agent ending in `Magnetary/<version>`), keeps the session token
  in `~/Library/Application Support/com.magnetary.desktop/session` (0600; not the Keychain, which would ask for the
  password after every ad-hoc rebuild) through the commands `token_get`, `token_set` and `token_clear`, hides the main
  window on close (the Dock icon brings it back) and uses the single-instance and opener plugins. `src/frame.rs` keeps
  the main window's size and place in `window.json` in points (saved 400 ms after a move or resize stops, and on
  close), restored only when its title bar lies on a connected screen and fitted between the minimum and that screen,
  else 1280×820 centered. The frame is always the normal one: zoomed (`maximized`) and `fullscreen` are flags beside it,
  so the window is built at its frame, zoomed while still hidden (un-zooming returns to the frame), and taken back to
  full screen once shown (`frame::show`, from the page's `window_ready` command, the 3 s fallback or the Dock icon).
  Not the window-state plugin: it restored a size saved on a 1× screen onto a Retina one, under
  the minimum, so the page fell into the phone layout. `capabilities/default.json` lists what pages may ask; `tauri.conf.json` holds the CSP. Icons come
  from `src/desktop/icon.svg` (`npm run icon -w src/desktop`). Rust: `brew install rustup && rustup default stable`; the
  package scripts put rustup's folder on PATH themselves. No Windows build, no CI, no auto-update yet.
- **The web side** asks only `src/web/src/lib/platform.ts`: `isDesktop()`, `serverUrl()` (the login page's Change,
  kept as `magnetary.server`, else the build's `VITE_SERVER_URL`, else the page's own origin, which in dev is the Vite
  proxy), `saveToken`, `webOrigin()` (invite links), `initPlatform()` (reads the token before the first render, sets
  `html[data-shell='mac']`, takes over link clicks) and `showWindow()` (the shell's `window_ready`). `api()` adds the client header and the bearer
  token there, sends no cookie and no keepalive to another origin, and forgets the token on a 401. Outside links open in
  the browser; a `target="_blank"` app link (the analytics marks) opens in the same window, and any app link with ⌘ in a
  new window. `mac:` (`theme.css`) styles only the Mac app: the sidebar makes room for the window buttons, and the top
  bar, the sidebar's top strip and a strip on the logged-out pages carry `data-tauri-drag-region`.
- **Offline mode** (built 2026-12-20, on since 2026-12-30 for the iPhone; plan
  `docs/superpowers/plans/2026-12-20-offline-sync.md`, design section 4). The switch is in code, not the UI:
  `offlineEnabled()` in `src/web/src/offline/enabled.ts` is true in the browser's production build only, so never in the
  Mac app (it sits beside the server), `vite dev` or the tests. All of it is in
  `src/web/src/offline/`; modules import only its `index.ts` (`offlineEnabled`, `queueable`, `useWhenQueued`,
  `noteBase`, `noteSaved`, `isUnreachable`), and the shell's seams (`api()`'s reachability listener, the query
  client's options and outbox watcher, `OfflineQueryProvider` in AppShell, the pill, the session gate's saved `me`,
  Log out) do nothing while it is off. On: the server's answers (network error, 502, 504, a 503 without our code)
  drive `onlineManager` with a `/api/health` ping (10 s backing off to 60 s, at once on focus); the query cache and
  the queued changes are saved per user in IndexedDB (30 days; `CACHE_BUSTER` in `offline/store.ts` drops all of it,
  queued changes too, so bump it only for a shape change); queueable changes (each module's `WebModule.offline`
  registry, `defineOfflineMutation({ fn, describe, keep? })`, ids `'<module>.<action>'`; the hook uses the same `fn`
  and spreads `...queueable(id, listScope)`) share one `outbox` scope and retry while the server is unreachable, and
  after a restart get `fn` back from the registry by `meta.offline`; every other mutation runs with
  `networkMode: 'always'`, so it fails at once with its own toast. A refused queued change (or any `note_conflict`)
  lands under Couldn’t sync in the sheet the top-bar pill opens ("Offline · 3 waiting", "Syncing…", "2 couldn’t
  sync"; `OfflinePill`, `OfflineSheet`), with the text it would have lost; a 401 keeps it for after the next
  login. Sheets close at once when their change is queued (`useWhenQueued`). Log out works offline and wipes the saved
  cache, queue and `me`; the desktop token is revoked when the server is back. Queueable: money's expense and income
  create, edit and delete, transfers, category and tag create and edit; a day's to-dos (add, tick, edit, delete,
  reorder, sub-items) and its note; goals (add, edit, tick, progress, reorder); a month's bill rows (pay, unpay,
  remove, one-off) and its note. A queued expense, income or paid bill shows in the saved lists at once
  (`money/transactions/pending.ts`, `usePayBill`); figures the server works out wait for the sync.
- **On the iPhone** (design `docs/superpowers/specs/2026-12-30-iphone-design.md`) the web app is added to the Home Screen
  and reaches the laptop through Tailscale (`tailscale serve --bg 7887`, never Funnel). `manifest.webmanifest` and the
  icons are in `src/web/public/`. `scripts/service-worker.mjs` (run by the Dockerfile, never for the Mac app) writes
  `sw.js` from `scripts/sw.template.js`: it keeps the build's files, never answers `/api`, and a new version is used the
  next time the app opens. While offline mode is on, `api()` gives a request 10 seconds (`timeoutMs`: null for the
  assistant and wallet insights; files have none), the opening session check 2 (4 with nothing saved) and the health ping
  4; a timeout pings at once, so a server that is only slow comes straight back. Loading ahead (`offline/preload.ts`): each module's
  `preload.ts` (`WebModule.preload`) lists the queries its hooks use (`xxxQuery` in `hooks.ts`), asked for two at a time
  at the start, after a sync and when the app is shown, when older than 15 minutes. Offline on a new day, Home shows the
  last one with when it was loaded, without the tiles marked `sameDay`.

### Domain invariants (shared by server and web)

- **Money is integer minor units**: `bigint` columns, `i64` in Rust. The API takes and returns decimal strings
  (`'12.50'`), converted with `toMinor` and `fromMinor` in `src/shared/src/money.ts` (`to_minor`, `from_minor` in the server's `shared/money.rs`). Never use floats for money. Conversion
  rounds half away from zero.
- **The sign follows the account.** Expense, `to_crypto` and transfer-out are negative. Income, `from_crypto` and
  transfer-in are positive. A correction can be either. Balance = opening balance + Σ transactions.
- **Token amounts are raw integer strings** (`numeric(78,0)`, read as text) plus `decimals`, and all token
  math uses big integers (`src/server/src/modules/crypto/units.rs`). A USD value past `Number.MAX_SAFE_INTEGER` cents counts as
  unpriced.
- **Wallets count in net worth only through crypto** (`crypto_usd_minor`), never as manual accounts. They have
  `type = 'wallet'`, which `/api/money/accounts` refuses; they are read and changed through `/api/crypto/wallets`,
  whose list answers `{ wallets, totalMinor }`. A total in the display currency is always the summed USD converted
  once (`crypto_total_minor`), so the Accounts page, the crypto tile and net worth agree to the cent.
- **Editing and deleting accounts.** `PATCH /api/money/accounts/:id` changes a bank or cash account's name, type and
  currency; a currency change keeps every amount's number and relabels it (nothing is converted). `DELETE` (and
  `DELETE /api/crypto/wallets/:id`, which first drops the wallet's chains, tokens and transfers) goes through money's
  `delete_account_row`: every transaction on the account is deleted, a transfer's other side stays on the other account
  as a `correction` in Unrecorded so that balance does not move, and bills and month rows that named the account keep
  none (their foreign keys `ON DELETE SET NULL`, migration `0015`). A wallet is never edited beyond its label, since
  the rest comes from the chain.
- **The app never takes a private key or seed phrase.** `containsSecret` (`src/shared/src/modules/crypto/crypto.ts`, `contains_secret` in the server's `crypto/chain.rs`) is
  checked in the address and the label, on the server and in the web forms. A secret is never echoed, stored or logged.
- **Only `expense` rows count** toward spending and limits. Transfers, crypto moves and corrections never do.
- **Category kinds.** A category is `expense`, `income`, `both` (migration `0025`: it shows in both sheets and takes
  either kind of row) or `system` (Unrecorded). `categoryFits` and `categoryCovers` (`src/shared/src/modules/money/types.ts`)
  are the one rule for which rows a category takes and where a deleted one's rows may move. Settings → Categories and
  limits sets the kind on create and edit; `PATCH` with `kind` answers 409 `kind_in_use` while transactions (main or
  extra) or bills of a kind it would drop still use it, and turning a category into `income` drops its limit. A limit
  belongs to `expense` and `both` categories and counts expense rows only.
- **Extra categories.** An expense or income has one main `category_id`, where its amount counts, and up to
  `MAX_EXTRA_CATEGORIES` (10) more categories of its kind (`extra_category_ids uuid[]`, migrations `0023`/`0024`;
  `extraCategoryIds` in `TransactionView`, the create and the patch). Spending, limits, analytics, Home and the Spending
  page's category chips count the main one only. `GET /api/money/transactions?categoryId=` finds a row by either. An
  array has no foreign key, so every write checks them (400 `unknown_category` / `category_kind_mismatch`; repeats and
  the main one are dropped), a category's usage counts them, and deleting it with `moveTo` moves them too.
- **Tags** are separate from categories: the user's own labels (`tags`, money's table, unique per user on
  `lower(name)`; `/api/money/tags`: `GET` with each tag's `uses`, `POST`, `PATCH /:id`, `DELETE /:id` takes it off every
  row; 409 `duplicate_name`), up to `MAX_TAGS` (10) per expense or income (`transactions.tag_ids uuid[]`, `tagIds`; 400
  `unknown_tag`). `TagName` drops a leading `#`. `?tagId=` filters the transactions. The sheets pick them with
  `TagPicker` (`money/transactions/fields.tsx`: Enter picks the tag the text names or the only match, or creates;
  Backspace in an empty box removes the last), rows show extra categories and #tags through `RowChips` (money's
  public), the Transactions page filters by tag, and Settings → Tags (`money/tags/TagsPage.tsx`, order 22) renames and
  deletes them.
- **Currencies.** An account can be in AZN, USD, EUR, GEL, TRY, RUB or GBP. The display currency and limit currencies
  are only USD or AZN.
- **Dates and months** are `YYYY-MM-DD` and `YYYY-MM` strings, with arithmetic in UTC (`src/shared/src/dates.ts`; day, week,
  month and year periods are in `src/shared/src/periods.ts`), in the years 1900 to 2999 (`inYears`, `in_years`): another year
  is refused like any bad date. On the server, "today" is the date in the user's time zone (else
  `APP_TZ`) and comes from the scope's `Clock`, never `new Date()`. The web app reads the same zone from `me`
  (`setAppTimeZone`, `zoneDate`, `zoneHour`, `msUntilMidnight` in `src/web/src/lib/today.ts`; `MeProvider` sets it), and a
  zone change reloads every query.
- **Creates are idempotent.** They accept an optional client-generated UUID (`src/web/src/lib/newId.ts`). Repeating a
  request with the same id and body returns the stored row. The same id with a different body, or an id another user
  already has, is 409 `id_conflict`.
- **A list is stored, never rebuilt.** A past period is never filled (but see `ensure_late_day` under Checklist days). Before any template write the current period is
  stored from the template as it was. A future period stored early (by acting on it) still previews what it lacks, and
  new items and switched-on templates due then join it when it becomes the current period. A stored row is a copy:
  later edits, switches and archiving never touch it, with one exception: a bill's change reaches its unpaid,
  not-dropped rows in stored months after the current one (an edit copies the new fields and due date; a switch-off,
  an archive or a schedule that leaves the month deletes the row). Paid, dropped, current and past rows never change,
  except that unpaying a row in a month after the current one brings it up to date the same way. Storing a future
  month locks its bills `FOR SHARE`, so a bill edit at the same moment is never copied in its old form.
- **Notes are markdown stored as typed** (at most 5000 characters, `NOTE_MAX_LENGTH`); nothing is converted on save.
  An empty body deletes the note. Home's note tile shows `noteExcerpt` (three plain-text lines, 160 characters). A
  note save answers 200 `{ updatedAt }` (null once deleted), and the day and month views carry `noteUpdatedAt`. A save
  with `baseUpdatedAt` (offline mode only) answers 409 `note_conflict` `{ body, updatedAt }` when the stored note's
  `updatedAt` differs (compared in ms, the row locked), so a queued save never overwrites a newer note.

### Web

- **The web contract** is `src/web/src/modules/types.ts`: `WebModule = { id, nav?, routes, more?, settings?, tiles?, offline?, preload? }`. The registry is
  `webModules` in `src/web/src/modules/index.ts` (Home, Expenses, Checklist, Goals, trading, money, crypto, quotes, weather, llm); `ModulesProvider` and
  `useModules()` (`src/web/src/modules/context.tsx`) hand it to the shell, and `createRoutes(modules)`
  (`src/web/src/app/router.tsx`) builds the routes. Adding a module is one line in `webModules` plus its folder: the nav,
  the More menu, the Settings sections, the routes and Home's tiles all come from the registry, not from `router.tsx`, `BottomNav` or
  `HomePage`.
- **Nav.** `nav: { label, to, order, icon }` makes a nav entry (Home 10, Expenses 20, Checklist 30, Trading 35, Goals 40). The
  sidebar lists them all; a phone's bottom bar holds the first four and More, whose menu starts with the rest (`barEntries`,
  `barMoreEntries` in `modules/context.tsx`). `more: [{ label, to, order }]` fills the More menu (Accounts 10,
  Transactions 20, Settings 30); a page under a More entry's path marks More as current. `settings: [{ id, label,
  description, to, order, icon }]` adds a card to the Settings hub (`src/web/src/app/settings/SettingsPage.tsx`, a shell
  route at `/settings` in `createRoutes`, with a small Log out pill beside its title, the cards two to a row and all one height): the shell gives Profile (order 8, `/settings/profile`: your details and the password side by side on a desktop, then the signed-in devices with Log out and Log out everywhere else), Appearance (10,
  `/settings/appearance`), Region (12, `/settings/region`: the time zone, set from the device, and the weather city, found from the IP, with Choose a city instead and Use my location), Home (14, `/settings/home`: every tile with a switch, in a `ReorderList`) and, for the admin only, Family (30,
  `/settings/family`, `FamilyPage.tsx`: the members, Make invite link and Reset link with a copy box, the on/off switch;
  a member gets the not-found page there); money gives Categories and limits (20, `/settings/categories`,
  `money/settings/CategoriesPage.tsx`) and Tags (22, `/settings/tags`); llm gives Assistant (16, `/settings/assistant`: the switch, one for each feature (`llm.expenses`, `llm.screenshots`, `llm.reviews`, on by default), this month's use against the limit, or "not set up on this server yet" without a model). A new kind of setting is one entry in a module, never an edit to the hub.
  A module's route is `page(path, () => import('./XPage').then((m) => m.XPage))` (`src/web/src/lib/page.ts`), never an
  `element`: each page is a file of its own, read when it is opened, and `preloadPages` (`main.tsx`) reads them all in the
  background after the first screen. Only the shell, Home and the tiles are in the start files, so nothing they import may
  pull in a page, zod or react-markdown (`AppShell` loads `QuickAddSheet` with `lazy` and `preloaded` for that reason, and
  mounts it when it is first opened). `vite.config.ts` puts what every start needs into one file (the `start` group);
  left to itself the bundler cut it into twenty small ones, and Home showed no sooner than before the split.
  Routes are children of the session gate, whose loader reads `GET /api/auth/me` and hands the user to everything
  inside through `MeProvider`, `useMe()`, `useSettings()` and `useSaveSettings()` (`src/web/src/lib/me.tsx`; a settings
  save shows at once and is undone if refused; reload `me` with the router's revalidator after a profile change, the only
  thing that asks again: the gate's `shouldRevalidate` keeps a query change such as `?month=` from waiting for `me`; once
  per browser and user, `settingsSeed.ts` sends a non-default local currency or theme up while the server has the
  default), inside `AppShell` (top bar, the Add expense and Add income buttons, nav; it owns the query client,
  so leaving the gate drops every cached answer, and Log out clears it first, so two people on one browser never see
  each other's data), and their paths are unique across modules. `/login` (email and password), `/join/:token` and
  `/reset/:token` (`src/web/src/app/auth/`, sharing `AuthFrame`) sit outside the gate. Browser-stored choices that hold
  a user's data carry their id (`lastAccountKey(userId)`). Any other path shows the not-found page.
- **Modules.** Each module lives in `src/web/src/modules/<id>/`: `index.tsx` (its `WebModule`), its pages, `hooks.ts`,
  `tiles/` and test fixtures. A module file imports another module only through that module's `public.ts`
  (`money/public`: `QuickAddSheet`, `useAccounts`, `useAllAccounts`, `useCategories`, `useAllCategories`;
  `crypto/public`: `CryptoSection`, `walletLabel`, `useWallets`). `AppShell` and the registry, which sit outside every
  module, may also use a module's `index`. `modules/contract.test.tsx` enforces both. The display currency is a context
  (`src/web/src/lib/currency.tsx`) that `AppShell` fills from the settings and saves back to them.
- **Language.** Every screen is in English or Azerbaijani, per person (`settings.locale`, default `'en'`; Settings →
  Appearance → Language), without an i18n library (`src/web/src/lib/i18n.tsx`). Each folder keeps its copy in a
  `messages.ts` (`const en = {…}; const az: typeof en = {…}; export const messages = { en, az }`, so TypeScript fails
  when Azerbaijani lacks a key); a component reads it with `useT(messages)`, a plain function or a hook's toast with
  `tr(messages)` at call time (a module-level constant cannot follow the language). Static registrations (`nav.label`,
  More entries, Settings cards, a tile's `title`) stay `string` and are getters (`get label() { return textOf({ en, az
  }); }`). `MeProvider` wraps the session in `<LocaleProvider key={locale}>`, so a switch remounts everything inside.
  The public pages (login, join, reset) use this browser's last language (`magnetary.locale`) with an EN | AZ switch in
  `AuthFrame`. Dates follow the language through `src/web/src/lib/format.ts` and `dateLocale()` ('8 dekabr, çərşənbə
  axşamı', 'Dekabr 2026'); numbers and money stay `en-US` in both. Server validation messages are mapped by
  `issueText` (`lib/sheetErrors.ts`). User data (category, account, wallet, template and goal names, notes, quotes,
  city names) is never translated; default categories are English for everyone. `src/lib/i18n.test.ts` fails when a
  catalog's keys differ or an Azerbaijani string equals its English one (unless listed in `SAME_IN_BOTH`). The word
  list (one term per concept) is in `docs/superpowers/plans/2026-12-16-accounts-3-azerbaijani.md`; keep using it.
  Tests are written in English (the default); a test of Azerbaijani renders inside `<LocaleProvider locale="az">` or
  calls `setAppLocale('az')` (`test-setup.ts` resets it to `'en'`).
- **Home** (`src/web/src/modules/home/`) asks `GET /api/home` once through `useHome(currency, today)` (key
  `['home', currency, today]`) and lays out every registered tile in a two-column grid: the tiles the user placed in their order, then the rest by
  `order`, hidden ones left out (`placeTiles`). A tile is
  `defineTile<T>({ id, title, order, size, Component })` with `size` `wide` (two columns), `half`, `tall` (two rows)
  `hero` (wide; on a desktop pinned top right, two rows tall, so the greeting and the quote stack beside it) or
  `panel` (wide, two rows tall on a desktop); the grid is `grid-flow-dense`, so no size combination leaves a hole,
  and its component gets `TileProps<T> = { data, currency, today }` and draws itself inside
  `TileFrame({ title, to, tone })` (`src/web/src/components/Tile.tsx`), whose title is the link that opens the tile's page
  and whose stretched `::after` makes the whole tile tappable. `TILE_IDS` in `shared` lists every tile id and the
  contract test checks that each has a spec. A tile whose server answer is an error shows `TileError` with Try again and
  the others carry on; one that throws while drawing is caught by `TileBoundary`. The tiles, in order: greeting 10
  (wide, no fill), quote of the day 15 (wide, no fill: today's stored quote, else the latest, else "on its way";
  no ZenQuotes link, the owner removed it; no shuffle button), net worth 20 (hero, teal), the clock 22 (wide,
  ink: a live 24-hour clock with raised seconds, the weekday, date and time left today, and the day as 24 coins, the
  hours gone in `coin` and the current one filling like a pie, in the user's time zone, `src/web/src/lib/useNow.ts`),
  the weather 24 (panel, white: now, feels like, high and low, wind, humidity, rain chance, sunrise and sunset (24-hour), then
  today and the six days after it, a cell each; hand-drawn icons from tokens), today 30 (tall, butter), streak 35 (half, white: the longest current habit streak, its habit and best, then three more habits; opens the stats), monthly bills 40 (half, blush), spending pace 60
  (half, white), goals 65 (wide, lilac), spent this month 70 (wide, mint), trading 75 (wide, white: the month's profit, today, and the month's days as
  green and red squares), crypto 80 (half, ink), today's note 90 (half,
  white). A figure in a half-width tile steps its text size down with its digits (`halfTileFigureSize`,
  `src/web/src/lib/figureSize.ts`), so `1,234,567.89 ₼` stays inside it.
- **API calls.** `api<T>()` in `src/web/src/lib/api.ts` throws `ApiError(status, code, issues)`. Any 401 except
  `invalid_credentials` sends the user to `/login`.
- **Queries.** The shared query keys and the cache helpers live in `src/web/src/lib/queries.ts`; each module's hooks, and
  the keys only it uses, live in its own `hooks.ts`. A key two modules reload is shared there (`billsMonth`, `bill`
  and `analytics` belong to expenses, but money's changes reload them too). After any change that moves money, call
  `invalidateMoney(client)`, which reloads Home, accounts, transactions and analytics; a change that only alters a
  tile's data invalidates `['home']`. `useDay` and `useMonth` opt out of `keepPreviousData` on purpose: another day's
  or month's data must never show in their place. An optimistic change (a tick, a reorder, an unpay) undoes only the
  failed item, reports a failure from the hook's own `onError` (a per-call callback dies with its component), and
  reloads through `afterLastMutation(client, mutationKey, then)` from `onSettled`, which runs once no mutation under
  that key is pending, however their microtasks interleave. Mutations that change one list share a TanStack mutation
  `scope`, so fast taps reach the server in the order made (each still shows at once, as `onMutate` runs while it
  waits): a day's to-dos `day:<date>`, a template `template:<id>`, goals `goals:<kind>:<period>`, a month's bill rows
  `month:<month>`, and each note `day-note:<date>` / `month-note:<month>` (a note save writes the server's answer to
  the cache only while no newer save of that note waits, so an older answer never replaces newer text).
- **Live updates.** `LiveSync` (in `AppShell`, in the browser and the Mac app) runs `startLive` (`src/web/src/lib/live.ts`):
  it reads `/api/live` with `fetch` (an `EventSource` can't send the Mac app's token) while the window is on screen, and a
  number this device didn't make reloads every query on screen, once no mutation is pending. It tries again after 1 to 5
  seconds, at once on focus or a new network, so it is also what finds a server that was away. After a remote change the
  phone loads ahead again (`onRemoteChange`). An open `NoteEditor` shows a newer note unless typed text waits to be saved.
- **Notes and lists.** `Markdown` (`src/web/src/components/Markdown.tsx`) renders a note with react-markdown, GFM and
  `remark-breaks`: raw HTML is skipped, an address the URL transform clears becomes plain text, links open in a new tab
  with `rel="noopener noreferrer"`, an image is never loaded (it is a link named by its alt text), headings are two
  levels lower, task-list boxes are static glyphs, and wide tables and code scroll inside their own box. `NoteEditor`
  has `Write` and `Preview` tabs, opens on Preview when a note exists, and saves 600 ms after typing pauses, when the
  page is hidden or left (with `keepalive`), and on unmount; key it by the day or month. `ReorderList` (a drag handle
  plus Move up and Move down buttons, the new order shown until the save settles) orders a day's own to-dos, a
  template's items, goals and a stored to-do's sub-items (each level; lists nest, and a press inside an inner row lifts
  only that row); a mouse drag starts after 5 px of movement, a touch drag after a 250 ms hold; from then on a `touchmove` listener that is not passive keeps the page from scrolling, without which the browser cancels the drag. Every date field is `DatePicker` (`src/web/src/components/DatePicker.tsx`: a button that opens the app's own calendar, floating over sheets, Monday first, with arrow, Home/End and Page Up/Down keys; never `<input type="date">`, whose macOS popup can't be styled; tests pick a day with `pickDate` from `test-utils`). `Switch`, `ArchivedGroup`, `PeriodSwitcher` and `src/web/src/lib/schedule.ts`
  (`scheduleLabel`, `startsLabel`) are shared between the pages too. A transaction's note shows in its row as `NoteChip` (`src/web/src/components/NoteChip.tsx`: full ink on a mist pill), never as plain secondary text.
- **Checklist** (`src/web/src/modules/checklist/`): `/checklist?date=` shows a day's to-dos (carried ones, the day's own in
  a `ReorderList`, and on a future day the template items as rows tagged `Preview` under a line saying what a preview
  is), Fill from template (`FillSheet`, from today on; its toast comes from `useFillDay`, so it survives the sheet
  closing) and the day's note. `/checklist/templates` and `/checklist/templates/:id` add, edit, switch, reorder,
  archive and restore templates and their items; an item's text and sub-items are edited by tapping it
  (`EditItemSheet`). The list shows each template as a card in `CARD_GRID` (butter while on, white while off, `track`
  when archived: name, schedule, item count, the first three items, the switch; each card loads its template for the
  preview), with an `AddCard`; the switch logic both pages share is `templates/switching.ts`. Sub-items are typed as an outline (`outline.ts`, `SubItemsField`, `ItemsEditor`): Tab or the
  indent button nests a row under the one above it, Shift+Tab or outdent moves it back, and its grip (drag), Alt+Up
  and Alt+Down or its Move buttons reorder it among its siblings with its own sub-items; the empty Add a sub-item row
  stays last (the shared parts are `checklist/outlineParts.tsx`). The template page's item list reorders each item's
  sub-items in place too (nested `ReorderList`, saved as the whole `subItems` through the item patch). Reordering on the day (`useReorderSubItems`) sends the whole list as `subItems` in the existing PATCH and
  shows it at once with the ticks the server keeps (`keepSubItemTicks`). On a day, a row's pencil opens
  `EditTodoSheet` (that day's text and sub-items), and each sub-item's own pencil opens it with `path` for that sub-item
  alone (its text and, above the deepest level, its own sub-items; saved as the to-do's whole `subItems` through the
  same PATCH, so a renamed sub-item starts unticked) and its trash deletes it with its own sub-items at once
  (`useDeleteSubItem`, the whole list without it, shown at once; offline id `checklist.deleteSubItem`), the to-do's trash deletes
  it at once with no confirmation, and Archive checklist at the top of the card archives the day at once (no
  confirmation, since it can be restored): its to-dos go into an "Archived checklist (n)" fold under the list
  (`ArchivedDay` in `todos.tsx`) that shows them as they were, with Restore, and Delete, which asks in `ConfirmDialog`
  first (the owner chose the fold on the day over a separate Archive page).
  `/checklist/stats` (`stats/StatsPage.tsx`; sidebar child Stats, and a Stats pill beside Templates on phones) has
  Week | Month | Year tabs and the period switcher as on Goals (`?tab=`, `?period=`; both pages and trading's stats use
  `components/PeriodTabs.tsx` and `lib/periodLabel.ts`), then four summary tiles (day score against the period before,
  perfect days, best and weakest weekday, longest current streak), the habits (`HabitGrid`: a cell per day, per week in
  a year, with done rate, current and best streak and usual tick time), the day score heatmap (`DayHeatmap`: seven
  days, a calendar, or a 53 × 7 grid) and When you tick (`TickHours`: 24 bars). `useChecklistStats` refetches on every
  visit.
- **Expenses** (`src/web/src/modules/expenses/`): three month pages share `ExpensesHeader` (title, a Spending | Bills |
  Analytics switcher on phones that keeps `?month=`, and the month switcher). `/expenses` is the month's spending (design
  `docs/superpowers/specs/2026-12-30-expenses-page-design.md`): every
  expense (bill payments tagged Bill) from `GET /api/money/transactions?kind=expense`. A teal card has the total, how the
  month compares with the one before and a bar per day (`spending/DayBars.tsx`: a tap keeps that day; the chosen
  category's share of each bar is lit; a day over twice the next dearest has a cut bar, `barScale`). Beside the list,
  staying in view, Where it went (`spending/WhereItWent.tsx`) lists the categories biggest first, each with what is left
  of its limit, and filters by them (`?category=`, `none` for uncategorized). The rows sit in a white tile per day with
  the date in its margin, a round badge in the category's tone (`spending/categoryTones.tsx`: by its place in Settings,
  so it never changes with the month) and open money's `TransactionForm`.
  It also filters by `?day=YYYY-MM-DD` and `?type=bill|everyday` (All | Everyday | Bills); a day and a category show as removable chips, and the total follows every filter, and
  `?tx=<id>` opens that expense's form once and drops itself from the URL (`spendingLinks.ts` builds these links). `/expenses/monthly-bills`
  is the month's stored bill list (a future month's rows are previews that can be paid early) under their spending
  categories (`groupByCategory`, in the categories' Settings order), with filters `?show=unpaid|paid` and
  `?category=<id>`: Mark paid opens `PayBillSheet`, a bill can be
  removed from the month, Add a bill for <month> adds a one-off, and the month has a note. `/expenses/analytics` draws
  seven tiles: the spending pace (teal), where it went (a category donut on white), the last six months (mint), day by
  day (butter), bills against everyday spending (blush), income against spending (lilac; three months ending with the one on screen, the current one through today and worded "so far") and the biggest expenses
  (white), each with a hidden table (`ChartTable`). Every data mark (a day, a slice or legend row, a month, the bills or
  everyday part, income or spending, a biggest expense, a pace column) is a real link that opens the filtered Spending
  page (income: `/transactions?month=&kind=income`) in a new browser tab. The old `/expenses?tab=analytics|bills` redirect. `/expenses/bills`
  (All bills: a summary row (every month's total in the display currency at today's rate, from `?currency=` on `GET /api/expenses/bills`, which adds each bill's `displayMinor`, with each currency's figure under it, or the figures alone without rates; active bills; due next), then one full-width white
  section per spending category, its bills in aligned columns (name and account, schedule, amount, status, a quick
  on/off switch, edit and archive), its monthly total per currency and an Add a bill that fills the category in) and `/expenses/bills/:id` add, edit, switch on and off, archive and restore bills and list each bill's payments.
  Settings → Categories and limits deletes an archived category (`DELETE /api/money/categories/:id?moveTo=`, 409 `not_archived` / `in_use`,
  usage from `GET …/:id/usage`): `DeleteCategoryDialog` asks where its transactions, bills and month rows move first.
  Bills are grouped by their category only; there is no separate bill group (tried and dropped, migration
  `0014_drop_bill_groups`). Bill views use white and mist, not blush.
- **Goals** (`src/web/src/modules/goals/`) are the fourth place in the bottom nav (Home, Expenses, Checklist, Goals, then
  More). The page has a tab for the week, the month and the year (`?tab=`, `?period=`), each period's goals in a lilac
  tile that can be reordered, and a sheet to add, edit, move to the next period or archive a goal. Its Home tile
  (`tiles/GoalsTile.tsx`, wide, lilac, order 65, between the spending pace and spent this month tiles) shows this week's
  ticked count and the furthest goal with its percent and a bar, and opens the page. A tick follows
  `useToggleTileItem`'s rules: only the failed goal flips back, the toast comes from the hook, and the list and Home
  reload once no tick of that period is waiting. An edit sends only the fields that changed since the sheet opened.
  A moved goal is history: its box and Archive stay, but its progress is only shown and its sheet edits nothing.
- **Trading** (`src/web/src/modules/trading/`) has five pages, listed under it in the sidebar. `TradingHeader`
  shows a Stats | Calendar | Calculator | Review | Plan switch only without that list: on a phone, or while the sidebar is folded
  (`data-folded` on the shell). `/trading/calendar` (`?month=`, `?day=`) shows the balance (`BalanceCard`,
  teal: always as of today, its pencil sets it) beside the daily risk (`RiskTile`: the limit, its percent and what is left
  today; it opens the plan), the month's figures, `MonthGrid` (days in
  mint or blush by result, stronger near the month's largest, with week totals from 640 px) and `DayPanel` beside it
  (the day's results, Add trade, the loss limit's warning, the note). A tap on any day opens it in `TradeSheet`, titled
  Trading day: the form (on the day's first result, else a new one) and under it `DayInfo` (the total, the results to
  switch the form to, the note, shown only, since its editor is in `DayPanel`); a day still to come only says so. `TradeSheet` logs one trade or a whole day in a wide
  sheet (`BottomSheet wide="extra"`) of two columns from `md` (a typed minus means a loss; Save and add another keeps the day). `/trading/plan` (`PlanPage`) sets the plan: a
  percent fills the daily loss limit in as it is typed, by the server's rule, and typing an amount clears the percent. `TradeSheet`'s screenshots (`ImagesField` in
  `images.tsx`: pasted, dropped or chosen) are sent as soon as they are picked (`usePictures`), so Save only names them;
  one that failed is tried again on Save. `usableImage` redraws a HEIC or a file over 10 MB as a JPEG and always answers a
  copy in memory: a picked `File` only points at the disk, and macOS deletes a screenshot dragged from its thumbnail, after
  which WebKit shows a broken image. An image is
  fetched with `apiFile` (an `<img>` can't send the Mac app's token), shown as small ones under its trade and large in
  `ImageViewer` (a native `<dialog>`), and blurred in privacy mode (`private-image`). `/trading` (`StatsPage`, `?tab=year|all`,
  `?period=`) has the figures, the running total, `MoneyBars` by month and weekday, coins and sides. `/trading/review` (`ReviewPage`,
  `?tab=day|week|year`, `?period=`) has the figures, the review in short, What works and What to fix (each point with its
  result, the likely reason and its trades, which open their day) and the rules; made only on a tap, and `useMakeReview`
  keeps `making` true when the page is left and opened again. It has no `offline`
  registry.
- **Position calculator** (`src/web/src/modules/trading/calculator/`, `/trading/calculator`; design
  `docs/superpowers/specs/2026-12-30-calculator-design.md`): the owner's own futures-calculator.html moved in. `compute.ts`
  is its math, pure (checked against the original on 300,000 random trades): size = money to lose / stop distance, then
  margin, quantity, fees, liquidation (isolated, estimate) and safe leverage. It works in plain floats, the one place that
  may, as nothing it finds is stored as money. What is typed is a tile per value (`TradeForm`:
  the amount butter, leverage lilac, entry white, the stop blush, the target mint) and the order is a teal ticket with a
  tear-off stub (`OrderTile`). The amount at risk is the plan's daily loss limit each time the page opens and after Reset,
  until another is typed or a saved setup brings its own (`planRisk` in `useCalculator`). Units are never picked: a value with several forms (price, %, R, USDT) shows them all, each a field
  (`Cell`); the one typed is filled (`slMode` and the like), the others follow from it (`fieldTexts` in `format.ts`).
  A `Cell` reads with thousands separated and turns into the plain number while edited, as a lone comma is a decimal point
  to `evaluate`; it also takes small sums ('1500 / 50') and arrow keys. The entry, stop and target prices, the size, the
  margin and the quantity each copy as a plain number. A warning sits in the tile it is about, on white, as red can't be read on blush or lilac (the day's loss limit under the
  amount, the liquidation beside the leverage, a margin past the balance under the margin). `TickerPicker` searches every
  coin with a logged trade (from the all-time stats) and the tickers added there, which are the setting `tickers`. The balance is the one typed in Calculator
  settings, else the trading balance. The last inputs and the settings stay on the device (`magnetary.calculator.<userId>`);
  saved setups are on the server (a tap on the name loads one), and Log result opens `TradeSheet` with the setup's coin,
  side, margin and leverage (`start`). `ReadChart.tsx` fills it from a chart that is chosen with Read a chart, or pasted or
  dropped anywhere on the page (`filled` in `screenshot.ts`): side, entry, stop and target, never the coin, the risk or the leverage,
  which are the owner's to type; a price the chart did not show is emptied, so the last trade's never stays. `ChartPanel` shows the
  screenshot while it is read ("Parsing the chart…", a beam sweeping over it, `animate-chart-read` in `theme.css`) and
  after, to check the prices against. It leaves a
  paste to an open sheet, and is hidden without a model. The page is clean on purpose: the owner had the targets in R table,
  the R buttons, the leverage slider, the trade's drawing and the extra figures removed; don't bring them back.
- **Accounts** (`money/accounts/AccountsPage.tsx`): the Bank and cash heading shows the active accounts' total in the
  display currency, summed from each account's `displayMinor` (so it agrees with net worth), or says it is unavailable
  without exchange rates. A bank or cash card opens `/accounts/:id` (`AccountPage.tsx`): a header card with the
  balance and the card's own pencil, trash and archive, a month switcher (`?month=`, never past the current month),
  money in, out and net, a day-by-day balance line (`BalanceChart.tsx`, a wrapper of the shared `components/DayLineChart.tsx`; each day is today's balance less every row
  dated later, `activity.ts`) and the month's rows by day, each opening `TransactionForm`. One query fetches all of
  the account's transactions (`useAccountTransactions`) and everything is derived from it.
- **Crypto** (`src/web/src/modules/crypto/`): the Accounts page shows wallets as cards (`WalletCard`, with bank accounts in
  the same `CARD_GRID` and an `AddCard`), and a wallet's page (`WalletPage`, `BackLink` to Accounts) shows its header,
  then the insights in `insights/` (worth line, allocation donut, monthly in and out, result by token, activity),
  hand-drawn SVG with a hidden `ChartTable` each, sharing `src/web/src/lib/chart.ts`. Delete wallet sits under Archive and
  asks in `ConfirmDialog`. A bank or cash card has a pencil and a trash icon at its top right (an archived one only the
  trash). The pencil opens `EditAccountSheet`: name, type, currency and balance (a new balance goes through
  set-balance, so the difference is booked in Unrecorded today); the trash confirms in `DeleteAccountDialog`.
- **Component tests** run in Vitest with jsdom. `src/web/src/test-setup.ts` makes every test behave as if reduced motion is
  on, so tests never wait for animations. `mockApi` in `src/web/src/test-utils.ts` answers requests by `'METHOD /path'` and
  fails any it has no route for; `emptyHomeRoutes()` answers Home with every tile empty.

### Visual design ("Playground")

- **Tokens** are in `src/web/src/styles/theme.css`, and they are the only colors. Page `mist`, text `ink`, `teal` for money
  and primary actions, `butter` (checklist), `blush` (bills), `lilac` (goals), `mint` (spending and positive change),
  white tiles, `pomegranate` for over a limit and negatives. Marks only, never text: `track`, `warn` and the chart tones
  `butter-deep`, `blush-deep`, `lilac-deep`, `mint-deep`, `slate`. Text on the dark tiles (teal, ink) only: `gain` and
  `loss`. Secondary text is `text-ink/72`; pomegranate text never sits on blush or lilac. The category chart tones are
  drawn on white only; charts on colored tiles use ink, teal or white marks. `check-contrast.ts` checks all of it, in
  both themes.
- **Dark mode** remaps the tokens under `html[data-theme='dark']` in `theme.css`, never `dark:` classes on every
  component: `white` becomes the lifted surface, `mist` the page, `ink` light text, `teal` a light teal, the pastels
  deep muted tones; a solid `bg-ink` (a chosen segment) turns into a light pill with dark `text-white`. A tile that must
  stay dark (teal, `night`, the toast, the spending total card) adds `tile-dark`, which puts the light-mode tokens back
  inside it. `night` is the ink tile's fill and `scrim` the sheet backdrop. Hover tints use `--tint`/`--tint-solid`.
  A `dark:` variant exists for the rare one-off. Never write a hex or `rgb()` color in a component.
- **Type** is Onest (`@fontsource-variable/onest`, checked by `check-font.ts` for every Azerbaijani letter and tabular
  figures). Page title 32 px / 800; greeting 30 px; net worth 44 px / 800 (34 px when the amount is long); tile figure
  26 px / 800; tile label 12 px / 600 at 72 % (75 % white on dark tiles). Every amount gets the `num` utility for
  tabular figures.
- **Shapes.** Tiles are `rounded-[26px] p-3.5` on a two-column grid with `gap-2.5`, the net worth tile
  `rounded-[30px]`. Buttons and pills are `rounded-full`; a segmented control is a pill with the chosen segment `bg-ink
text-white`. Secondary actions all share one look: `TILE_PILL_CLASS` on white tiles (soft teal pill, teal text,
  `PlusIcon` for add actions), `PAGE_ACTION_CLASS` beside a page title (white, teal text, faint ring) and
  `DANGER_PILL_CLASS` for deletes; a section's add action sits right of its heading. Sheets slide up from the bottom. No gray drop shadows. Every tap target is at least 44 px.
- **Motion.** Numbers roll when the currency switches, a check draws when it is ticked, list items animate in and out
  and sheets slide up. Nothing animates on load. Every animation turns off under `prefers-reduced-motion` (Motion has
  its own switch; the CSS sets durations to nothing).
- **Adding money.** Add expense (solid teal) and Add income (white, teal text) are separate buttons: on a
  desktop compact pills in the top bar, left of the theme, privacy and currency controls; on a phone floating above
  the bottom nav. The sidebar holds navigation only. Each opens `QuickAddSheet` with a fixed
  `kind`; the sheet has no Expense | Income switch. While the server has a model and the person's assistant is on,
  a Describe row above the form (`DescribeRow`, `draft.ts`'s `applyDraft`) sends one sentence to
  `POST /api/money/drafts` and fills only the fields the draft has. Only the income sheet lists wallets under Paid into. It is a wide
  dialog on a desktop (`BottomSheet wide`, two columns from `md`: the amount as a big figure on a mist (expense) or
  mint (income) panel, Paid from, the date with Today and Yesterday, the note and the other currency behind its button
  on the left; the categories on the right). Categories are picked with `CategoryPicker`
  (`money/transactions/fields.tsx`, also in `TransactionForm`): a search box filters the chips, and a name no category
  has yet offers Create "…", which posts a category of the sheet's kind and picks it (409 `duplicate_name` is
  explained); Enter in the box picks the only match or creates. The chips are checkboxes (one tab stop, arrows move):
  the first picked is the main category (marked Main), the rest are extra categories; unpicking the main one promotes
  the first extra one. Opening an expense or income (`TransactionForm`) shows the same wide sheet from the same parts in `fields.tsx`
  (`SHEET_GRID_CLASS`, `AmountHero`, `DateField`, `OtherCurrencySection`), with the account read-only
  (`ReadOnlyField`) and Delete beside Save.
- **Sidebar collapse.** The small round button on the sidebar's edge folds it to 72 px of icons (labels become
  tooltips and screen-reader text, sub-pages hide) and back; `useSidebarCollapsed` (`src/web/src/lib/sidebar.ts`) keeps
  the choice in localStorage as `magnetary.sidebar`. It sits outside the sidebar's scrolling part, which would clip it. A
  section with sub-pages has a chevron that folds them away (`useClosedSections`, `magnetary.sidebar.closed`; all open at first). More entries carry an optional `icon` for it (money gives
  Accounts, Transactions and Settings theirs).
- **Toasts** (`useToast`, `src/web/src/components/Toast.tsx`) are an ink pill with a mark: a green (`gain`) check for a
  success, and a rose (`loss`) exclamation mark when a call passes `'error'`, which every "Couldn’t …" toast does.
- **Cards.** A card that opens something has `card-link` (`theme.css`): its title is a stretched link
  (`card-link-target`, `after:absolute after:inset-0`), and the whole card takes a faint tint on hover, with no ring or border
  (kept light on purpose), never only its title (`TileFrame` does this for every Home tile with a link). A card for something that can be changed
  carries round icon buttons at its top right from `src/web/src/components/CardActions.tsx` (`CardIconButton`,
  `PencilIcon`, `TrashIcon`, `ArchiveIcon`, `RestoreIcon`; `tone="dark"` on teal or night cards): pencil opens the
  same edit sheet as the thing's own page, trash deletes after `ConfirmDialog`, archive where the API only archives
  (bills). They sit above the stretched link (`z-10`). Account, wallet and template cards and All bills rows follow it.
- **Logo.** The coin puller: a horseshoe magnet lifting a coin. `Logo` (`src/web/src/components/Logo.tsx`, from tokens; the
  coin is `coin`) sits in the sidebar; `src/web/public/favicon.svg` follows the system theme and
  `apple-touch-icon.png` is the iOS icon; `docs/brand/` keeps the fixed-color SVGs (mark, lockup, app icon, dark ones).
- **Hover.** Anything clickable gets a light tint on hover (`theme.css`, under `@media (hover: hover)`: ink at 7 % on
  light surfaces, white at 14 % on teal or ink). A delete that can't be undone asks in `ConfirmDialog` (Cancel has
  focus); smaller ones use the two-tap `useAsked` or none.
- Copy is sentence case, with no all-caps labels and the typographic apostrophe (’). An action keeps one name through
  its flow: "Add expense" → "Expense added", "Mark paid". An empty state says what to do next.

## Conventions

- The server and the Mac shell are Rust, everything else is TypeScript. This is the owner's explicit choice for this
  project (Rust for the backend since 2026-12-23) and overrides their global "JavaScript only" rule. TypeScript strings use
  single quotes; Rust is formatted by `cargo fmt` (`src/server/rustfmt.toml`) and must pass clippy (`npm run typecheck`).
- The remote is `origin` (`git@github.com:vagifrzada/magnetary.git`, since 2026-12-16), tracking `main` and
  `develop`. Push only when the owner asks. Commit messages are one plain sentence saying what changed and
  why (see `git log`), with no AI-attribution trailers.
