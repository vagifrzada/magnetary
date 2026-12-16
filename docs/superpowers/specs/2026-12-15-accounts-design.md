# Magnetary: user accounts, profiles and per-user settings (design, 2026-12-15)

## Context

Magnetary is single-user today: one password (a bcrypt hash in `MAGNETARY_PASSWORD_HASH`), a `sessions` table that
belongs to no one, `/api/auth/me` answering `{ ok: true }`, and settings (currency, theme, privacy, sidebar, last
account) kept in each browser's localStorage. None of the ~25 tables records who owns a row. The first spec listed
"multiple users" as a non-goal.

The owner wants their family to use it, **each person with fully separate data**, their own profile and their own
settings, and later an LLM that analyzes a person's spending and suggests how to spend more wisely. Separating the
data per user comes first: an LLM must only ever see one person's data.

Decisions the owner made (2026-12-15):
- Who logs in: the owner plus family, each with their own separate data.
- Keeping data apart: a `user_id` on every personal table, filtered by every service, guarded by a contract test and
  a cross-user test (no Postgres RLS, no schema per user).
- Joining: the owner (admin) makes one-time invite links. No public sign-up, no email server.
- Login: email and password. The email is only a login name and nothing is emailed.
- Per-user settings: name, display currency, theme, **time zone and weather city**, **Home tiles** (hide and reorder),
  **Azerbaijani UI**. Quick-add defaults were not picked.
- Admin sees no family member's data. Admin only invites, resets and turns people off.

Size: a large project, the biggest refactor so far (every module, ~50 service functions, 44 `clock.today()` calls,
61 server test files). It is split into four phases, each with its own implementation plan, built in this order:

1. **Users and data separation**: users, login, invites, the family admin, `user_id` everywhere, jobs per user.
2. **Profile and settings**: profile, password, devices, server-side settings, time zone, weather city, Home tiles.
3. **Azerbaijani UI**: its own short brainstorm, then a plan (translating every label is a separate large job).
4. **LLM insights**: brainstormed later. Phases 1 and 2 lay the groundwork; nothing calls an LLM yet.

## Non-goals (this round)

- **No sharing.** This is multi-tenant with one tenant per person (shared database and schema, `user_id` on every
  personal row). Two people cannot share an account, a bill or a list; a household layer above users would be a later
  project (owner, 2026-12-15: "no sharing needed for now").
- No public sign-up, billing, organizations or emails sent.
- No deleting users (turning someone off keeps their data).
- No admin view of anyone else's data.
- No Postgres row-level security.

## Approaches considered (data separation)

| Approach | Trade-off | Verdict |
|---|---|---|
| `user_id` + scoped services + contract and cross-user tests | Fits the code as it is; a forgotten filter is caught by tests and composite foreign keys, not by the database itself | **Chosen** |
| The above + Postgres row-level security | Database refuses other users' rows, but every request needs its own transaction and `SET LOCAL`, jobs need a bypass role, and external calls inside requests hold connections | Not chosen: more moving parts than a family app needs |
| One Postgres schema per user | Queries barely change, but migrations run per schema and drizzle-kit fights it | Dropped |

## Before anything touches the real data

The owner's data has no backup (`magnetary_pgdata` is the only copy). Before the first migration of phase 1 runs on
it: `pg_dump -Fc` the `magnetary` database into `backups/magnetary-2026-12-xx.dump` (folder gitignored), restore it
into a scratch database to prove the dump works, and only then rebuild with `npm run up`. Never `docker compose down -v`.

---

## Phase 1: users and data separation

### Tables (migration `0020_users`, plus generated follow-ups if drizzle-kit splits them)

- `users`: `id uuid`, `email text` (unique on `lower(email)`), `name text`, `password_hash text`, `role`
  (`'admin' | 'member'`), `disabled_at timestamptz null`, `created_at`.
- `sessions`: gains `user_id` (FK `users`, cascade) and drops `password_fingerprint`. The migration deletes every
  session; the owner logs in once more.
- `auth_links`: one-time links. `id`, `kind` (`'invite' | 'reset'`), `token_hash` (sha256, unique; same scheme as
  `hashToken` in `server/src/auth/sessions.ts`), `user_id` (null for an invite until it is used), `created_by`,
  `expires_at` (invite 7 days, reset 24 hours), `used_at`.
- `user_settings`: `user_id` PK, `data jsonb`, `updated_at` (filled in phase 2; created now so the owner's row exists).
- **Every personal table gets `user_id uuid not null references users on delete cascade`**, child tables too
  (`day_items`, `checklist_template_items`, `month_bills`, `transactions`, `wallet_chains`, `wallet_tokens`,
  `wallet_transfers`, …), so every filter is one column and the contract test can check it.
- **Shared tables stay as they are**: `fx_rates`, `daily_quotes`, `weather_reports`, `token_meta`,
  `crypto_day_prices`, plus `users`, `sessions`, `auth_links`. (`token_modes`, the tokens hidden or shown by hand, is
  personal: its key becomes `(user_id, chain, token)`.) This list is the contract test's allowlist.
- **Keys that are unique app-wide now become unique per user**: `categories.name` → `(user_id, name)`,
  `day_notes.date` → PK `(user_id, date)`, `month_notes.month` → `(user_id, month)`,
  `networth_snapshots.date` → `(user_id, date)`, wallets `(family, address)` → `(user_id, family, address)`, and
  any other natural key the builder finds while going through each `schema.ts`.
- **Composite foreign keys for every id a request body can carry**, so a cross-user reference fails in the database
  even if a service forgets to check: the parent gets `unique (id, user_id)` and the child references
  `(x_id, user_id)`. This covers transaction → account, category and transfer pair; bill and month row → category
  and account; month row → bill; day item → template item; template item → template; goal → `moved_from`; and wallet
  → account. Where the FK is `ON DELETE SET NULL` today (migration `0015`), use Postgres's column list
  `ON DELETE SET NULL (account_id)` so `user_id` is never nulled. Write that SQL by hand if drizzle-kit can't express it.
- **Backfill inside the migration**: insert one admin row (placeholder email `owner@magnetary.local`, empty
  `password_hash`), set every existing row's `user_id` to it, then add `NOT NULL`, the keys and the FKs. The new
  migration must not use the `'wallet'` enum value (see CLAUDE.md, Migrations).

### Owner bootstrap

At boot, `bootstrapOwner` (in `server/src/auth/`) finds an admin whose `password_hash` is empty and fills it from
`MAGNETARY_PASSWORD_HASH` plus a new `MAGNETARY_OWNER_EMAIL`, so the owner keeps today's password and gains an email
login. A fresh install works the same way, because the migration inserts the same placeholder row. After that the
password lives in the database. The env hash is only read for this bootstrap, and `docker-compose.yml` and
`.env.example` say so.

### How the user reaches the code

- `requireAuth` (`server/src/auth/sessions.ts`) joins the session to its user (not disabled, not expired) and sets
  `req.auth = { userId, role, timeZone }`.
- A per-request **scope**, `type Scope = { db: DbExecutor; userId: string; clock: Clock }`, built by
  `scopeOf(req, deps)`. `clock` is `systemClock(user's time zone)`, so "today" is per user without touching the 44
  `clock.today()` call sites beyond swapping `deps.clock` for `scope.clock`. Until phase 2 adds the setting, every
  user's zone is `APP_TZ`.
- **Service functions take a `Scope` instead of `db`**. Inside a transaction they pass `{ ...scope, db: tx }`. Every
  select, update and delete filters `eq(table.userId, scope.userId)`, and every insert sets it. A row of another user
  reads as not found (404), never 403, so nothing reveals that it exists.
- `public.ts` exports take a `Scope` too (money's reads, `computeLimits`, `cryptoUsdMinor`, …).
- **Idempotent creates**: ids are global primary keys, so a client id that already exists under another user answers
  409 `id_conflict` and never returns that row. Only the same user with the same body gets the stored row back.
- `TileContext` gains `scope`, and `loadTiles` passes it to each provider.
- `ServerModule` gains `seedUser?(scope)`, which runs when a user is created and for every user on boot
  (idempotent). Money's default categories and "Unrecorded" move there. Expenses' Claude and Spotify bills are not
  given to new users (they were the owner's).
- **Jobs become per user**: `forEachUser(deps, fn)` goes over active users one at a time with each user's scope; one
  user's failure is logged and the loop carries on. In phase 1 everyone shares `APP_TZ`, so the schedules stay as they
  are (checklist fill 00:05, month-bill fill on the 1st, net worth snapshot 23:55) and only loop over users. Phase 2,
  with per-user time zones, moves the fills to every 15 minutes (ensure each user's current period in that user's
  zone; idempotent, and reads still ensure too) and the snapshot to every 5 minutes (any user whose local time is past
  23:55 and who has no snapshot for that local date). Global jobs stay global: rates, quotes and token prices; the
  crypto sync covers every wallet.

### Auth API (`/api/auth`, public except where noted)

- `POST /login { email, password }` → 204 + cookie. Unknown email, wrong password and a disabled user all answer
  401 `invalid_credentials`; `web/src/lib/api.ts`'s exception for `invalid_password` follows the rename. The limiter
  (`server/src/auth/limiter.ts`) counts per IP (5 in 15 minutes, as now) and per email (10 in 15 minutes).
- `POST /logout` (session).
- `GET /me` (session) → `{ user: { id, email, name, role } }`; phase 2 adds `settings`.
- `GET /links/:token` → `{ kind, email? }` while the link is usable, else 410 `link_expired`.
- `POST /join { token, name, email, password }` → creates the member, runs `seedUser`, logs them in.
- `POST /reset { token, password }` → sets the password, ends all that user's sessions, logs them in.
- Passwords: at least 8 characters and at most 72 bytes (bcrypt's limit), hashed with the existing `hashPassword`.

### Family admin API (`/api/admin`, admin only, 403 `forbidden` otherwise)

- `GET /users` → name, email, role, disabled, created, last seen (the newest session). No data of theirs.
- `POST /invites` → `{ url }`, shown once.
- `POST /users/:id/reset-link` → `{ url }`.
- `PATCH /users/:id { disabled }` → turning someone off deletes their sessions; the last admin and yourself cannot be
  turned off.
- No deleting users in this round (turn off keeps their data).
- Lockout recovery without email: `npm run set-password -w server -- <email> '<password>'` sets any user's password
  and ends their sessions. `revoke-sessions` gains an optional `--user <email>`.
- `auth` already is reserved; add `admin` and `account` to `RESERVED_MODULE_IDS`.

### Web

- `LoginPage` asks for email and password. New public routes outside the session gate: `/join/:token` (name, email,
  password) and `/reset/:token` (new password).
- The session gate loads `useMe()` (key `['me']`) and provides the user. Logout and any 401 call
  `queryClient.clear()`, so the next person on a shared laptop never sees cached data.
- localStorage keys that hold per-user data get the user id in them (`magnetary.lastAccount.<userId>`).
- Settings hub gains **Family** (admin only): the member list, Make invite link (copy button), Reset link, the on/off
  switch. Copy is sentence case and the look follows Settings' existing cards.
- The greeting tile and the sidebar show the user's name and initials.

### Tests (focused on the real risk, per the owner's rules)

- Mechanical: `testDeps()` and the helpers create one test user and a `testScope()`. Existing tests move from `db`
  to scope; fix what breaks, write nothing new beyond the three below.
- `server/test/modules.test.ts` gains a schema check: every table not in the shared allowlist has a non-null `user_id`.
- One cross-user test file: user A's rows in every module (account, transaction, category, bill, month row, template,
  day, goal, wallet, note) are invisible to user B across lists, `/:id` routes, body references and Home tiles
  (404 or absent), and B's attempt to use A's account or category id fails.
- One migration test (`migrateThrough(db, '0019_weather_reports')`, insert old-shape rows, run the rest): every old
  row ends up owned by the single admin and the per-user keys hold.

---

## Phase 2: profile and settings

### Settings model

`user_settings.data` is validated by a zod `UserSettings` in `shared/src/settings.ts`, where every field has a
default, so a new setting never needs a migration. `PATCH /api/account/settings` merges top-level keys and validates.

| Key | Default | Used by |
|---|---|---|
| `currency` | `'USD'` | `CurrencyProvider` (`web/src/lib/currency.tsx`) |
| `theme` | `'system'` | `useThemePreference` (`web/src/lib/theme.ts`) |
| `timeZone` | `APP_TZ` | the per-request `Scope.clock`, the web's "today", the clock tile |
| `weather` | `null` (env's place) | the weather tile and job |
| `home` | `{ hidden: [], order: [] }` | Home's tile list |
| `locale` | `'en'` | added in phase 3 |

Privacy blur and sidebar collapse stay per device in localStorage. Theme also keeps its localStorage copy, because the
inline script in `web/index.html` paints before the app loads, and the server's value overwrites the copy once `me`
arrives. On the first login after the switch, the browser's saved currency and theme seed the server settings if the
server still has the defaults.

### Account API (`/api/account`, session)

- `PATCH /profile { name?, email? }`.
- `POST /password { current, next }` ends every other session of the user.
- `GET /sessions` (device from the user agent, created, last used), `DELETE /sessions/:id`, `DELETE /sessions`
  (all except this one). `sessions` gains `user_agent` and `last_used_at`; `last_used_at` is updated at most once an
  hour.
- `GET/PATCH /settings`.

### Time zone

- The setting is picked from `Intl.supportedValuesOf('timeZone')` with a search field.
- Server: `Scope.clock` uses it, and `home-clock` answers it instead of `APP_TZ`.
- Web: `web/src/lib/today.ts` drops the hard-coded `Asia/Baku` and reads the zone from `me` (4 importers plus
  `useToday`). Changing the zone invalidates every query.

### Weather city

- The weather module gains a router: `GET /api/weather/places?q=` searches Open-Meteo's free geocoding API through
  `fetchImpl` (verify its URL and response with a fixture at build time).
- The setting stores `{ name, latitude, longitude }`.
- The tile reads the report for the user's place. The 30-minute job refreshes every distinct place among users plus
  the env default (`weather_reports` is already keyed by place).

### Home tiles

- Settings → Home lists every tile with a switch and a `ReorderList`.
- The server skips the providers of hidden tiles.
- The web sorts by the user's order, falls back to each spec's `order` for tiles the user never placed, and keeps the
  dense grid.

### Web pages (shell settings, `web/src/app/settings/`)

- **Profile**: name, email, password, signed-in devices.
- **Appearance**: theme, and the language in phase 3.
- **Region**: time zone, weather city.
- **Home**: tiles.
- **Family** (from phase 1, admin only).

Currency stays the top-bar switch, now saved to the server.

---

## Phase 3: Azerbaijani UI (own brainstorm and plan)

Direction to confirm in its brainstorm: no i18n library. Typed message catalogs per module (`messages.ts` with `en`
and `az`; TypeScript fails when `az` lacks a key), a `useT()` hook, and `Intl` with `az-AZ` for dates, numbers and
plurals. API error codes map to messages on the web, as now. User data (category names, quotes from ZenQuotes) is
not translated. The Onest font already covers every Azerbaijani letter (`check-font.ts`). Open questions for that
brainstorm: who reviews the translations, and whether default category names for new users should be in Azerbaijani.

Settled 2026-12-15/16 (plan: `docs/superpowers/plans/2026-12-16-accounts-3-azerbaijani.md`): the owner checks the
translations in the app; a new member starts in English; default category names stay English for everyone. Dates
follow the language (`Intl` `az`); numbers and money keep one format in both languages, because amounts are typed
with a dot (my call).

## Phase 4: LLM insights (postponed by the owner on 2026-12-16; own brainstorm when it comes back)

What phases 1 and 2 give it:
- Every read takes a `Scope`, so an insights module can only gather one person's data, through other modules'
  `public.ts`.
- Settings can hold an opt-in (`ai.enabled`, off by default) without a migration.

To decide then:
- The provider. Read the `claude-api` skill first; the latest Claude models are the default.
- What is sent: aggregates such as monthly category totals, limits, bills and pace, rather than raw rows or notes.
- Per-user monthly spend caps with an `ai_usage` table.
- Where suggestions show up in the app.

---

## Docs to update as each phase lands

- `CLAUDE.md`: the Auth paragraph, the module contract (`Scope`, `seedUser`, `forEachUser`, the shared-table list),
  the invariants (per-user data, admin sees no data), the Web settings and the session gate.
- `docs/status.md`: what was built, the backup file and the owner's new login (email from `MAGNETARY_OWNER_EMAIL`).
- This file is the design. Each phase
  gets a plan under `docs/superpowers/plans/` through the writing-plans skill.

## Verification

- `npm run typecheck` and `npm test` (shared, server, web) pass after each phase, with the three new focused tests
  in phase 1.
- Before the real data is migrated: the dump exists and restores into a scratch database.
- After `npm run up`:
  - log in with the old password and the new email; every account, bill, checklist and goal is still there and the
    totals match the numbers before the migration (net worth, Bank and cash total, December spending);
  - make an invite link, open it in a private window, join as a test member, and confirm that member sees an empty
    app with default categories and none of the owner's data;
  - change the member's time zone and weather city and see today, the clock and the weather follow;
  - hide a Home tile;
  - turn the member off and see their session end.
- The test member is created only in this way and turned off afterwards; no destructive action on the owner's data.
