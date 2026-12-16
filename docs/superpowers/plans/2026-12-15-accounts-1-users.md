# Accounts phase 1: users and data separation, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> This project's owner overrides parts of those skills: see Global Constraints.

**Goal:** Family members log in with their own email and password and see only their own data. The owner invites
them, resets their passwords and turns them off.

**Architecture:**
- **Data:** one database and one schema, with a `user_id` on every personal table. The migration hands every
  existing row to the owner.
- **Request flow:** each request gets a `Scope` (`{ db, userId, clock }`) built from its session. Every module
  service takes that scope instead of `db` and filters by `userId`.
- **Integrity:** composite foreign keys make a cross-user reference fail in the database.
- **Auth:** an app-level router for login, invite links, password resets and the admin's family list.

**Tech stack:**
- Server: Express 5, Drizzle 0.45 on PostgreSQL 17, bcryptjs.
- Shared: zod 4 schemas in `shared`.
- Web: React 19, TanStack Query, React Router, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-accounts-design.md` (phase 1 section; phases 2–4 are not in this plan).

## Global Constraints

- **The owner's data has no backup.** Task 1 dumps it before anything else. Never run `docker compose down -v`, and
  never press delete, archive or clear on the real data.
- **Only these tables stay shared:** `fx_rates`, `token_meta`, `crypto_day_prices`, `daily_quotes`,
  `weather_reports`, `users`, `sessions`, `auth_links`. Every other table has `user_id uuid not null references
  users(id) on delete cascade`.
- **Another user's row reads as missing.** It gets the same status and error code as a random unknown uuid, never 403.
- **Error codes:**

  | Code | Status | When |
  |---|---|---|
  | `invalid_credentials` | 401 | Unknown email, wrong password or a disabled user (replaces `invalid_password`) |
  | `link_expired` | 410 | An invite or reset link that is expired, used or unknown |
  | `email_taken` | 409 | Joining with an email that already has an account |
  | `forbidden` | 403 | A member calls `/api/admin` |
  | `cannot_disable_self` | 409 | The admin tries to turn themselves off |
  | `too_many_attempts` | 429 | Login limiter (unchanged) |
  | `id_conflict` | 409 | A client id already taken, including by another user |

- **Emails** are trimmed, lowercased, valid and at most 254 characters. **Passwords** are at least 8 characters and
  at most 72 bytes in UTF-8. **Names** are trimmed, 1–60 characters.
- **Links:** an invite lasts 7 days and a reset link 24 hours. Both work once. Tokens are 32 random bytes in
  base64url, and the database keeps only `hashToken(token)` (the existing sha256 helper).
- **Login limiter:** 5 failures per IP and 10 per email, each within 15 minutes.
- **Code style:** TypeScript, single quotes, 120 columns, American English, sentence-case copy with the typographic
  apostrophe (’).
- **Owner's working rules** (override the TDD and commit steps of the sub-skills):
  - Write only the new tests this plan names, and fix the existing tests a change breaks.
  - Each task ends with `npm run typecheck` (once it can be green, see Task 3) and that task's test files.
  - No e2e, no Playwright, no screenshot passes, no per-task review chains.
  - Do not commit; the owner asks for commits. Never push.
- **Parallel lanes:**
  - Order: Tasks 1–3 run in sequence. After them, three lanes can run side by side in their own git worktrees
    (sibling folders, e.g. `../magnetary-lane-a`), each with its own `TEST_DATABASE_URL=…/magnetary_test_<lane>`.
  - Lane A: Tasks 4 → 5 → 6. Lane B: Tasks 7 → 8. Lane C: Tasks 9 → 10.
  - Tasks 11 and 12 run after the lanes merge.

## Review Focus

1. **A create that reuses another user's client id** (an idempotent create with the same uuid) answers 409
   `id_conflict`, never 500 and never the other user's row. Pinned in Task 11.
2. **A transfer, payment or bill that names another user's account or category id** fails as an unknown id, and the
   other user's balances don't move. Pinned in Task 11.
3. **Two people on one browser:** after A logs out and B logs in, no cached screen shows A's data. Pinned in Task 10.
4. **A disabled user's open session** gets 401 on the next request. Pinned in Task 2.
5. **Email case and spaces:** ` Owner@Example.com ` logs in as `owner@example.com`, and joining with an email that
   differs only in case answers 409 `email_taken`. Pinned in Tasks 2 and 9.

---

### Task 1: Back up the real data

**Files:** `.gitignore` (add `backups/`).

- [ ] **Step 1:** Dump the database while the stack is up:
  `docker compose exec -T postgres pg_dump -U magnetary -Fc magnetary > backups/magnetary-2026-12-15.dump`.
- [ ] **Step 2:** Prove the dump restores:
  - `docker compose exec -T postgres createdb -U magnetary magnetary_restore_check`
  - `docker compose exec -T postgres pg_restore -U magnetary -d magnetary_restore_check < backups/magnetary-2026-12-15.dump`
  - Compare `select count(*)` of `transactions`, `accounts` and `day_items` with the live database. They must match.
  - Then `dropdb magnetary_restore_check`.
- [ ] **Step 3:** Write down today's net worth (USD), the Bank and cash total and December's spending total from the
  running app. Task 12 compares against them. Record the dump's file name in `docs/status.md` (Read first: data and git).

### Task 2: Users, sessions and login by email

**Files:**
- Create: `server/src/auth/users.ts`, `server/src/auth/context.ts`, `server/scripts/set-password.ts`
- Modify: `server/src/db/schema.ts` (`users`, `sessions`, `authLinks`, `userSettings`), `server/src/auth/sessions.ts`,
  `server/src/auth/routes.ts`, `server/src/auth/limiter.ts`, `server/src/app.ts`, `server/src/config.ts`,
  `server/src/index.ts`, `server/scripts/revoke-sessions.ts`, `server/package.json` (script `set-password`),
  `shared/src/schemas.ts`, `.env.example`, `docker-compose.yml` (comment: the hash is only read to set up the owner)
- Test: `server/test/auth.test.ts` (rewrite for email login), `server/test/config.test.ts`

The migration itself is written in Task 3, together with every module's `user_id`. This task's schema changes go into
that same migration.

**Interfaces (produces):**

```ts
// server/src/db/schema.ts
users: id uuid pk, email text not null (unique index on lower(email)), name text not null,
       passwordHash text not null default '', role text not null check in ('admin','member'),
       disabledAt timestamptz null, createdAt
sessions: + userId uuid not null → users cascade; − passwordFingerprint
authLinks ('auth_links'): id, kind text check in ('invite','reset'), tokenHash text unique, userId uuid null → users cascade,
       createdBy uuid not null → users cascade, expiresAt, usedAt null, createdAt
userSettings ('user_settings'): userId uuid pk → users cascade, data jsonb not null default '{}', updatedAt

// shared/src/schemas.ts
Email, NewPassword, UserName (zod, per Global Constraints)
LoginBody = { email: Email, password: string 1..200 }
type UserRole = 'admin' | 'member'
type MeView = { user: { id: string; email: string; name: string; role: UserRole } }

// server/src/auth/context.ts
type AuthContext = { userId: string; sessionId: string; role: UserRole }
declare global { namespace Express { interface Request { auth?: AuthContext } } }

// server/src/auth/users.ts
type UserRow = typeof users.$inferSelect
userByEmail(db: DbExecutor, email: string): Promise<UserRow | undefined>
createUser(db: DbExecutor, input: { email; name; passwordHash; role: UserRole }): Promise<UserRow>   // 409 email_taken
setPassword(db: DbExecutor, userId: string, passwordHash: string): Promise<void>   // also deletes all their sessions
bootstrapOwner(db: Db, owner: { email?: string; name?: string; passwordHash?: string }): Promise<void>

// server/src/auth/sessions.ts
createSession(db: DbExecutor, userId: string, now: Date): Promise<string>   // sweeps expired sessions
deleteUserSessions(db: DbExecutor, userId: string, exceptSessionId?: string): Promise<number>
revokeSessions(db: Db, userId?: string): Promise<number>
requireAuth(deps: AppDeps): RequestHandler   // sets req.auth; 401 unauthorized when missing, expired or user disabled

// server/src/auth/limiter.ts — keyed by string now
createLoginLimiter(clock, max, windowMs): { isBlocked(key: string): boolean; recordFailure(key: string): void; reset(key: string): void }
```

- `AppDeps` loses `passwordHash` and `passwordFingerprint` goes from the code.
- `Config` gains `ownerEmail` (`MAGNETARY_OWNER_EMAIL`) and `ownerName` (`MAGNETARY_OWNER_NAME`, default `'Owner'`).
- `index.ts` no longer throws when `MAGNETARY_PASSWORD_HASH` is empty. It runs `bootstrapOwner` right after the
  migrations.

- [ ] **Step 1: Rewrite `server/test/auth.test.ts`** around a seeded admin `TEST_EMAIL` / `TEST_PASSWORD` (helpers from
  Task 3; until then create the user in `beforeEach` with `createUser`):
  - `POST /api/auth/login { email: ' Owner@Test.local ', password }` → 204 and a cookie. `GET /api/auth/me` → `{ user: { email: 'owner@test.local', role: 'admin', … } }`.
  - Wrong password, unknown email: both → 401 `invalid_credentials`.
  - The per-email limit is a unit case on `createLoginLimiter(clock, 10, 15 * 60_000)` keyed by email: the 11th
    `isBlocked` after 10 failures is true, and false again after 15 minutes. (Supertest calls come from one IP, so the
    per-IP limit of 5 would trip first over HTTP.) Keep the existing per-IP case.
  - Setting `disabled_at` on the user while the agent holds a session → the next `GET /api/auth/me` is 401.
  - `setPassword` ends every session of that user and none of another user's.
  - `bootstrapOwner`:
    - an admin with an empty hash gets the given email, name and hash;
    - an admin that already has a hash is left alone;
    - an empty hash and no email throws `Error('Set MAGNETARY_OWNER_EMAIL and MAGNETARY_PASSWORD_HASH in .env to finish setting up the owner account.')`.
- [ ] **Step 2: Implement the interfaces above.**
  - Login, when the email has no user (or the user has an empty hash), still runs one `verifyPassword` against a fixed
    dummy bcrypt hash, so response time doesn't reveal which emails exist.
  - `set-password.ts` takes `<email> '<password>'`, hashes with `hashPassword` and calls `setPassword`.
  - `revoke-sessions.ts` takes an optional `--user <email>`.
- [ ] **Step 3:** Run `npm test -w server -- test/auth.test.ts test/config.test.ts`. Expected: PASS. Typecheck is not
  expected green until Task 6.

### Task 3: Migration `0020_users`, the `Scope` and the module contract

**Files:**
- Create: `server/src/modules/scope.ts`, `server/drizzle/0020_users.sql` (generated, then hand-edited),
  `server/test/users-migration.test.ts`
- Modify:
  - every module's `schema.ts`;
  - `server/src/modules/types.ts`, `server/src/modules/runtime.ts`, `server/src/jobs/index.ts`;
  - `server/src/modules/home/routes.ts`, `server/src/modules/quotes/index.ts`, `server/src/modules/weather/index.ts`;
  - `server/test/helpers.ts`, `server/test/modules.test.ts`.

**Interfaces (produces):**

```ts
// server/src/modules/scope.ts
type Scope = { db: DbExecutor; userId: string; clock: Clock }
scopeOf(req: Request, deps: ModuleDeps): Scope          // throws HttpError(401,'unauthorized') without req.auth; clock = deps.clock (phase 2 adds the user's zone)
userScope(deps: ModuleDeps, userId: string): Scope
mine<T extends { userId: AnyPgColumn }>(table: T, scope: Scope): SQL    // eq(table.userId, scope.userId)
forEachUser(deps: ModuleDeps, fn: (scope: Scope) => Promise<void>, label: string): Promise<void>
  // active users (disabled_at null) one at a time, ordered by created_at; a failure logs `[jobs] ${label} failed for user ${id}:` and continues

// server/src/modules/types.ts
TileContext = { today: string; currency: DisplayCurrency; scope: Scope }
ServerModule.seedUser?: (scope: Scope) => Promise<void>
RESERVED_MODULE_IDS = ['auth', 'health', 'admin', 'account']

// server/src/modules/runtime.ts
seedNewUser(deps: ModuleDeps, scope: Scope): Promise<void>     // every module's seedUser hook in registry order; join passes a tx scope
seedAllUsers(deps: ModuleDeps): Promise<void>                    // seedNewUser for every active user; index.ts runs it after seedModules

// server/test/helpers.ts
TEST_EMAIL = 'owner@test.local'
testUser(db: Db, input?: { email?: string; name?: string; role?: UserRole }): Promise<UserRow>   // creates with TEST_PASSWORD (bcrypt cost 4) and runs seedNewUser
testScope(email = TEST_EMAIL): Promise<Scope>     // finds or creates that user (admin when TEST_EMAIL) and returns its scope on the fixed clock
loggedInAgent(app: Express, email = TEST_EMAIL): Promise<Agent>
seedAll(): Promise<void>   // global seeds, then the test owner and its seedUser
```

**Schema rules for every personal table** (`categories`, `accounts`, `transactions`, `networth_snapshots`, `bills`,
`month_bills`, `month_notes`, `checklist_templates`, `checklist_template_items`, `day_items`, `day_notes`, `goals`,
`wallets`, `wallet_chains`, `wallet_tokens`, `wallet_transfers`, `token_modes`):

- **Add the column:** `userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' })`, plus
  an index on `user_id` where no key below starts with it.
- **Change these keys:**
  - `categories`: `unique(name)` becomes `unique(user_id, name)`.
  - `day_notes`: primary key `(user_id, date)`.
  - `month_notes`: primary key `(user_id, month)`.
  - `networth_snapshots`: primary key `(user_id, date)`.
  - `token_modes`: primary key `(user_id, chain, token)`.
  - `wallets_family_address`: becomes `(user_id, family, address)`.
- **Parents** get `unique(id, user_id)`: `accounts`, `categories`, `bills`, `month_bills`, `checklist_templates`,
  `checklist_template_items`, `goals`, and `wallets (account_id, user_id)`.
- **Composite foreign keys** replace the single-column ones (`foreignKey({ columns: [child, userId], foreignColumns: [parent.id, parent.userId] })`):

  | Child column | Parent | On delete |
  |---|---|---|
  | `transactions.account_id` | `accounts` | (none) |
  | `transactions.category_id` | `categories` | (none) |
  | `transactions.bill_id` | `bills` | `SET NULL (bill_id)` |
  | `transactions.month_bill_id` | `month_bills` | (none) |
  | `bills.category_id` | `categories` | (none) |
  | `bills.account_id` | `accounts` | `SET NULL (account_id)` |
  | `month_bills.bill_id` | `bills` | (none) |
  | `month_bills.category_id` | `categories` | (none) |
  | `month_bills.account_id` | `accounts` | `SET NULL (account_id)` |
  | `checklist_template_items.template_id` | `checklist_templates` | (none) |
  | `day_items.template_item_id` | `checklist_template_items` | (none) |
  | `goals.moved_from` | `goals` | (none) |
  | `wallets.account_id` | `accounts` | (none) |
  | `wallet_chains`, `wallet_tokens`, `wallet_transfers` `.wallet_id` | `wallets` | cascade |

  For the `SET NULL` rows, declare `onDelete('set null')` in Drizzle and hand-write the column list in the SQL, so the
  snapshot and schema.ts agree and `user_id` is never nulled.

- [ ] **Step 1: Write `server/test/users-migration.test.ts`** with `freshTestDatabase` and
  `migrateThrough(db, '0019_weather_reports')`.
  - Insert old-shape rows with raw SQL: a category, an account, an expense transaction, a bill, a month row, a day
    note, a networth snapshot, a session, and a `wallet` account with its `wallets` row. Leave the enum value out if it
    clashes; the migration batch rule only concerns migrations themselves.
  - Then run `runMigrations`. Assert:
    - `users` has exactly one row: role `'admin'`, email `'owner@magnetary.local'`, `password_hash = ''`.
    - Every inserted row's `user_id` is that id.
    - `sessions` is empty.
    - `user_settings` has the owner's row.
    - A second user can insert a category with the same name as the owner's.
    - The owner can't insert a second category of that name (unique violation).
    - A transaction for the second user that points at the owner's account fails with a foreign key violation.
- [ ] **Step 2: Edit the schemas per the rules**, then run
  `npm run db:generate -w server -- --name=users`, rename the output to `0020_users.sql` if needed, and hand-edit it
  into this order:
  1. Create `users`, `auth_links` and `user_settings`.
  2. `INSERT INTO users (email, name, password_hash, role) VALUES ('owner@magnetary.local', 'Owner', '', 'admin')`,
     then the owner's `user_settings` row.
  3. Sessions: `DELETE FROM sessions`, add `user_id` not null with its FK, drop `password_fingerprint`.
  4. Per personal table: add `user_id` nullable, `UPDATE … SET user_id = (SELECT id FROM users)`, set not null, add
     the FK.
  5. Swap the keys.
  6. Add the parent uniques, then drop the old FKs and add the composite ones.

  Do not mention the `'wallet'` enum value.
- [ ] **Step 3: Implement `scope.ts`, the contract changes and the helpers.**
  - `loadTiles` passes `{ today: scope.clock.today(), currency, scope }`, and `homeRouter` builds the scope with
    `scopeOf`.
  - Quotes and weather tiles ignore `scope` (shared data).
  - Every router factory keeps its `(deps)` signature and builds `scopeOf(req, deps)` per handler as its module is
    converted (Tasks 4–8).
- [ ] **Step 4: Add the schema contract to `server/test/modules.test.ts`.** Every `PgTable` exported from
  `server/src/db/schema.ts` whose name is not in the shared list (Global Constraints) has a `user_id` column that is
  not null. `user_settings` passes (it has one) and `auth_links` is shared.
- [ ] **Step 5:** Run `npm test -w server -- test/users-migration.test.ts test/modules.test.ts test/auth.test.ts`.
  Expected: PASS.

**Conversion rules** (every service from here on):
- A function that touches a personal table takes `scope: Scope` as its first parameter instead of `db`, and inside a
  transaction passes `{ ...scope, db: tx }`.
- Every select, update and delete on a personal table adds `mine(table, scope)`. Every insert sets
  `userId: scope.userId`.
- Every `onConflict… target` on a reshaped key uses the new key.
- An idempotent create looks the existing row up by `id` and `userId`. When the insert hit a conflict and that lookup
  finds nothing, it throws 409 `id_conflict`.
- Functions on shared tables (`loadRateBook`, `syncRates`, quotes, weather, token metadata and prices) keep `db`.
- `today` comes from `scope.clock.today()`.
- A module's tests replace `deps.db` with `await testScope()`.

### Task 4 (lane A): Money

**Files:** `server/src/modules/money/**` (services, routes, `seed.ts`, `jobs.ts`, `tiles.ts`, `public.ts`) and the
money tests (`accounts`, `categories`, `category-delete`, `transactions`, `money`, `money-public`, `money-jobs`,
`networth-compute`, `fx` where it touches personal tables, `constraints`).

**Interfaces:**
- Consumes: Task 3's `Scope`, `mine` and `forEachUser`.
- Produces: every `money/public.ts` export that touches a personal table takes `Scope` first: `activeAccountViews`,
  `deleteAccountRow`, `requireManualAccount`, `categoryIdByName`, `listCategoryViews`, `netWorth`,
  `insertTransaction`, `requireCategoryOfKind`, `requireOpenAccount`, `billPaymentHistory`, `deleteMonthBillPayment`,
  `monthBillPayments`, `accountNames`, `expensesBetween`, `incomeBetween`. `loadRateBook(db)` and `RateBook` are
  unchanged.

- [ ] **Step 1: Convert the services and routes** per the conversion rules.
  - `seedCategories` becomes the module's `seedUser` (same rules, per user). `getUnrecordedId(scope)`.
  - A transfer requires both accounts through the scoped `requireOpenAccount`.
  - Category delete with `moveTo` moves only this user's rows. It touches `bills` and `month_bills` through
    `mine(…)`.
  - The `snapshot` job and its `atStart` run `takeSnapshot` inside `forEachUser(deps, …, 'money/snapshot')`. The
    rates jobs stay global.
  - Where expenses or crypto call a changed export, give the caller a `scope` parameter up to its route. Those modules
    are finished in Tasks 5 and 6.
- [ ] **Step 2:** Run `npm test -w server -- test/accounts.test.ts test/categories.test.ts test/category-delete.test.ts test/transactions.test.ts test/money.test.ts test/money-public.test.ts test/money-jobs.test.ts test/networth-compute.test.ts test/constraints.test.ts`.
  Expected: PASS.

### Task 5 (lane A): Crypto

**Files:** `server/src/modules/crypto/**` and the crypto tests (`wallets`, `crypto-http`, `crypto-jobs`,
`crypto-boot`, `sync`, `insights`, `roi`).

**Interfaces:** produces `cryptoUsdMinor(scope, …)` and `walletViews(scope, …)` in `crypto/public.ts`.

- [ ] **Step 1: Convert.**
  - Two users may add the same address (the key is per user).
  - `token_modes` reads and the upsert at `routes.ts` use `(userId, chain, token)`.
  - `POST /wallets/refresh` queues only this user's wallets.
  - The sync queue keeps taking wallet ids. `sync.ts` reads the wallet's `user_id` and writes it into
    `wallet_chains`, `wallet_tokens` and `wallet_transfers`.
  - `settleChainsAtBoot` and the 6-hourly sync stay global over all wallets.
  - Insights are scoped by wallet ownership. `crypto_day_prices` and `token_meta` stay shared.
- [ ] **Step 2:** Run the crypto test files above. Expected: PASS.

### Task 6 (lane A): Expenses

**Files:** `server/src/modules/expenses/**` and the expenses tests (`bills`, `month-*`, `limits`, `pace`,
`analytics`, `expenses-jobs`, `lists`, `bills-migration`, `month-lists-migration`). Delete `seed.ts`,
`server/test/expenses-seed.test.ts` and the `seed` entry in `expenses/index.ts`: new users get no default bills, and
the owner already has theirs.

**Interfaces:** produces `monthFor(scope, …)`, `computeLimits(scope, …)` and `spendingPace(scope, …)` in
`expenses/public.ts`.

- [ ] **Step 1: Convert.**
  - The month `PeriodListStore` (`months/lists.ts`) takes the scope, and `insertMissing` sets `user_id`.
  - The `month_notes` upsert targets `(userId, month)`.
  - `followBillInLaterMonths` filters by user.
  - `GET /bills?currency=` sums only this user's bills.
  - The job runs `ensureMonth` inside `forEachUser(deps, …, 'expenses/ensure this month')`.
- [ ] **Step 2:** Run the expenses test files above, then `npm run typecheck`. Expected: PASS, and typecheck is green
  for the first time since Task 2.

### Task 7 (lane B): Checklist

**Files:** `server/src/modules/checklist/**` and the checklist tests (`days`, `day-lists`, `fill`, `clear-day`,
`templates`, `sub-items`, `checklist-jobs`, `checklist-migration`, `dayview` if it touches the db).

- [ ] **Step 1: Convert.**
  - `checklistStore` and `ensureDay` take the scope.
  - The `day_notes` upsert targets `(userId, date)`.
  - Soft-deleted templates stay per user.
  - The job runs `ensureDay` inside `forEachUser(deps, …, 'checklist/ensure today')`.
  - The greeting, today and note tiles use `ctx.scope`.
- [ ] **Step 2:** Run the checklist test files above. Expected: PASS.

### Task 8 (lane B): Goals

**Files:** `server/src/modules/goals/**`, `server/test/goals.test.ts`.

- [ ] **Step 1: Convert.**
  - `moveGoal`'s copy keeps the composite `moved_from` FK and the conflict target `goals.movedFrom`.
  - `reorderGoals` locks only this user's rows, ordered by id (this also fixes the parked follow-up "locks rows without
    `ORDER BY id`").
  - `goalsWeekTile` uses `ctx.scope`.
- [ ] **Step 2:** Run `npm test -w server -- test/goals.test.ts`. Expected: PASS.

### Task 9 (lane C): Invite links, resets and the family admin API

**Files:**
- Create: `server/src/auth/links.ts`, `server/src/auth/adminRoutes.ts`, `server/test/family.test.ts`
- Modify: `server/src/auth/routes.ts`, `server/src/app.ts` (mount `/api/admin` after `requireAuth`, before the
  modules), `shared/src/schemas.ts`

**Interfaces (produces):**

```ts
// shared
JoinBody = { token: string; name: UserName; email: Email; password: NewPassword }
ResetBody = { token: string; password: NewPassword }
type LinkView = { kind: 'invite' | 'reset'; email: string | null }
type LinkCreated = { path: string }            // '/join/<token>' or '/reset/<token>'; the web prefixes its origin
type FamilyMember = { id; email; name; role: UserRole; disabled: boolean; createdAt: string; lastSeenAt: string | null }
FamilyPatch = { disabled: boolean }

// server/src/auth/links.ts
createLink(db: DbExecutor, input: { kind; userId?: string; createdBy: string; now: Date }): Promise<string>  // token
peekLink(db: DbExecutor, token: string, now: Date): Promise<{ kind; userId: string | null } | null>
consumeLink(tx: DbExecutor, token: string, kind, now: Date): Promise<{ id; userId: string | null }>  // SELECT … FOR UPDATE; 410 link_expired
```

**Routes:**
- `GET /api/auth/links/:token` → `LinkView` (the user's email for a reset) or 410.
- `POST /api/auth/join` (in one transaction):
  1. `consumeLink(…, 'invite')`;
  2. `createUser` with role `member` (a taken email → 409 `email_taken`, and the link stays unused because the
     transaction rolls back);
  3. set the link's `used_at` and `user_id`;
  4. `seedNewUser` with the transaction's scope;
  5. create a session.

  Answers 201 with the cookie.
- `POST /api/auth/reset`: `consumeLink(…, 'reset')`, `setPassword` (ends all sessions), new session → 204 with the
  cookie.
- `/api/admin` (`requireAdmin`: 403 `forbidden` unless `req.auth.role === 'admin'`):
  - `GET /users` → `FamilyMember[]` by `created_at`. `lastSeenAt` is the newest session's `created_at`.
  - `POST /invites` → 201 `LinkCreated`.
  - `POST /users/:id/reset-link` → 201 `LinkCreated`, and earlier unused reset links of that user are marked used.
    An unknown id → 404 `not_found`.
  - `PATCH /users/:id` with `FamilyPatch`. Turning someone off sets `disabled_at` and deletes their sessions; turning
    them on clears it. Your own id → 409 `cannot_disable_self`.

- [ ] **Step 1: Write `server/test/family.test.ts`:**
  - The admin makes an invite. `GET /links/:token` → `{ kind: 'invite', email: null }`.
  - Join creates a member, who is logged in and has the default categories.
  - The same link a second time → 410.
  - A link past 7 days (advance the fixed clock) → 410.
  - Joining as `' OWNER@test.local '` → 409 `email_taken`, and the link still works afterwards.
  - A member calling `GET /api/admin/users` → 403 `forbidden`.
  - Reset: the member's old session gets 401 and the new password logs in.
  - Turning the member off → their agent gets 401. Turning yourself off → 409 `cannot_disable_self`.
- [ ] **Step 2: Implement the interfaces and routes above.**
- [ ] **Step 3:** Run `npm test -w server -- test/family.test.ts test/auth.test.ts`. Expected: PASS.

### Task 10 (lane C): Web: login, join, reset, family and per-user cache

**Files:**
- Create: `web/src/app/auth/JoinPage.tsx`, `web/src/app/auth/ResetPage.tsx`, `web/src/app/settings/FamilyPage.tsx`,
  `web/src/app/settings/familyHooks.ts`, `web/src/lib/me.tsx`
- Modify:
  - `web/src/app/auth/LoginPage.tsx`, `web/src/app/router.tsx`, `web/src/lib/api.ts`;
  - `web/src/lib/storage.ts`, `web/src/app/settings/SettingsPage.tsx`;
  - `web/src/modules/expenses/PayBillSheet.tsx`, `web/src/modules/money/transactions/QuickAddSheet.tsx`;
  - the greeting tile (in `web/src/modules/checklist/tiles/`) and `web/src/app/AppShell.tsx` (`SideNav`);
  - tests: `LoginPage.test.tsx`, `router.test.tsx`, `SettingsPage.test.tsx`, and every `mockApi` that answers
    `GET /api/auth/me` with `{ ok: true }`.

**Interfaces (produces):**

```ts
// web/src/lib/me.tsx
MeProvider({ me: MeView, children })
useMe(): MeView['user']
// web/src/lib/storage.ts
lastAccountKey(userId: string): string      // 'magnetary.lastAccount.<userId>'; LAST_ACCOUNT_KEY goes
// web/src/app/settings/familyHooks.ts — keys ['admin', 'users']
useFamily(), useCreateInvite(), useCreateResetLink(), useSetMemberDisabled()
```

**Behavior:**
- `requireSession` returns the `MeView` from `GET /api/auth/me`, and `SessionGate` wraps the shell in `MeProvider`.
- **Login page:** Email (`type="email"`, `autoComplete="username"`) and Password. The 401 message is
  `'Wrong email or password. Try again.'`. `api.ts` skips the redirect for `invalid_credentials`.
- **`/join/:token` and `/reset/:token`** are public routes beside `/login`. Each loads `GET /api/auth/links/:token`:
  - A 410 shows `'This link has expired or was already used. Ask for a new one.'`.
  - Join asks for Name, Email and Password (`autoComplete="new-password"`). Reset asks for New password.
  - On success, `navigate('/', { replace: true })`. A 409 `email_taken` shows
    `'That email already has an account. Log in instead.'` with a link to `/login`.
- **Logging out**, the unauthorized handler, and a successful login, join or reset each call `queryClient.clear()`
  before navigating.
- **Family page** (`/settings/family`; the hub shows its card only when `useMe().role === 'admin'`; the route answers
  the not-found page for a member):
  - Each member is one row: name, email, an `Admin` tag for the admin, `Last seen <date>`, a `Switch` labeled
    `'On'` (none for yourself), and a `TILE_PILL_CLASS` button `'Reset link'`.
  - `'Make invite link'` (`PAGE_ACTION_CLASS`, right of the heading) shows the full URL
    (`window.location.origin + path`) in a box with `'Copy'` and the line `'Works once, for 7 days.'`.
  - A reset link shows the same box with `'Works once, for 24 hours.'`.
  - Toasts: `'Invite link made'`, `'Reset link made'`, `'Couldn’t make the link'` (error),
    `'<name> turned off'`, `'<name> turned on'`.
- **Greeting and sidebar:** the greeting tile says `Good morning, <first word of name>` (the existing greeting with the
  name added), and the sidebar shows the name with an initials circle in `coin` above Settings.

- [ ] **Step 1: Add one assertion to `SettingsPage.test.tsx`:** after Log out, the shared query client has no queries
  (`queryClient.getQueryCache().getAll()` has length 0).
- [ ] **Step 2: Implement.** Fix the broken web tests: change `{ ok: true }` to a `MeView` fixture (`ME_FIXTURE` in
  `web/src/test-utils.ts`) and update the login field labels.
- [ ] **Step 3:** Run `npm test -w web -- src/app src/lib` and the expenses and money test files that use the last
  account. Expected: PASS.

### Task 11: Cross-user isolation test

**Files:** Create `server/test/isolation.test.ts`.

- [ ] **Step 1: Write the test.**
  - User A is `TEST_EMAIL`; user B comes from `testUser(db, { email: 'b@test.local' })`. Each has a logged-in agent.
  - A creates one of each: account, expense category, expense, transfer between two of A's accounts, bill, one-off
    month row, month note, template with an item, day to-do, day note, goal, wallet (inert queue).
  - For each of A's ids, B's `GET`, `PATCH` and `DELETE` on its route must answer the same status and `error` code as
    the same request with `randomUUID()`.
  - B's lists contain none of A's ids: accounts, transactions, categories (only B's defaults), bills, the month,
    templates, the day, goals, wallets. B's `GET /api/home?currency=USD` net worth total is `'0.00'` and its bills tile
    is empty.
  - B's `POST /api/money/transactions` with A's `accountId`, and then with A's `categoryId`, answers as for a random
    uuid. A's account balance is unchanged.
  - B's `POST /api/goals { id: <A's goal id>, … }` → 409 `id_conflict`. Do the same for a transaction id.
  - B adds the same wallet address as A → 201.
  - B's hide or show of a token leaves A's `token_modes` alone.
- [ ] **Step 2:** Run `npm test -w server -- test/isolation.test.ts`. Expected: PASS. A failure is a missing `mine(…)`
  or `userId`: fix the service, not the test.

### Task 12: Docs, full run and going live

**Files:** `CLAUDE.md`, `docs/status.md`, `.env.example`, `README` if it mentions the password.

- [ ] **Step 1: Update `CLAUDE.md`:**
  - Auth: users, email login, invite and reset links, the admin. `MAGNETARY_PASSWORD_HASH` and
    `MAGNETARY_OWNER_EMAIL` are only for setting up the owner. New scripts `set-password` and
    `revoke-sessions --user`.
  - Module contract: `Scope`, `scopeOf`, `mine`, `seedUser`, `forEachUser`, `TileContext.scope`, the shared-table
    list.
  - Invariants: per-user data, another user's row reads as missing, and the admin sees no one's data.
  - Seeds: no default bills.
  - Web: `MeProvider`, the Family page, the cache cleared on logout.
- [ ] **Step 2:** Run `npm run typecheck` and `npm test`. Expected: all three packages pass.
- [ ] **Step 3:** Add `MAGNETARY_OWNER_EMAIL` (and optionally `MAGNETARY_OWNER_NAME`) to the root `.env`, keep the
  existing hash, then `npm run up`.
  - Log in with the new email and the old password.
  - Net worth, the Bank and cash total and December's spending must equal the figures read before Task 1's dump
    (write them down in Task 1).
- [ ] **Step 4: Live check.**
  - Make an invite link, join in a private window as `test-member@local`, and confirm an empty app with default
    categories.
  - Turn the member off and see that window go back to login.
  - Never touch the owner's data.
- [ ] **Step 5:** Update `docs/status.md`: what was built, the dump file, the owner's new login, and that the test
  member exists (turned off).
