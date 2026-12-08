# Personal Board — Plan 1: Core Board Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A working personal board covering manual bank and cash accounts, expenses paid from a chosen account, a USD/AZN switch, category limits in USD or AZN, a monthly bills checklist, a daily to-do checklist with a note, spending and net worth, all in the "Caspian" look.

**Architecture:** An npm-workspaces monorepo. `shared/` holds the money and date helpers, the zod schemas and the API types. `server/` is an Express 5 API on PostgreSQL through Drizzle; its business rules are pure functions fed by thin database loaders, and its scheduled jobs run in-process. `web/` is a React SPA built with Vite, Tailwind v4 and Motion. In production Express serves both `/api` and the built SPA. Crypto (plan 2) and deploy (plan 3) are **out of scope** here.

**Tech Stack:** Node 24, TypeScript, Express 5.3, PostgreSQL 17 (Docker), drizzle-orm 0.45 + drizzle-kit 0.31 + pg 8, zod 4, bcryptjs 3, node-cron 4, Vitest 5 + supertest, React 19, Vite, Tailwind 4 (`@tailwindcss/vite`), react-router 8 (import from `'react-router'`), @tanstack/react-query 5, motion 15 (`'motion/react'`), @fontsource-variable/geologica, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-budget-tracker-design.md`

## Global Constraints

- TypeScript in every package, with single-quoted strings everywhere (owner rule).
- Money is integer minor units (`bigint` column, `mode: 'number'`), and the API takes amounts as decimal strings like `'12.50'`. Floats are never used for money arithmetic. Conversion rounds half away from zero.
- Account currencies are limited to `AZN USD EUR GEL TRY RUB GBP`. The display currency and the limit currency are `USD | AZN` only.
- Rates are CBAR's official rates, stored as AZN per 1 unit. **The primary source is valyuta.com** (`GET https://valyuta.com/api/calculator/<CODE>/AZN/<YYYY-MM-DD>` → `{"body":[{"from":"USD","to":"AZN","result":1.7,"date":"2026-12-04","source":"cbar"}],"code":200}`, already per 1 unit), because **cbar.az resets connections from servers outside Azerbaijan** and production runs on a VPS in France. The fallback is CBAR's own XML, `https://www.cbar.az/currencies/DD.MM.YYYY.xml` (`Value / Nominal`).
- "Today" means the date in `APP_TZ` (default `Asia/Baku`). Dates are `YYYY-MM-DD` strings and months are `YYYY-MM`.
- Signed amounts are relative to the account: expense, to_crypto and transfer-out are negative; income, from_crypto and transfer-in are positive; corrections can be either.
- Palette: caspian `#0E3B43`, sea glass `#DCEBE8`, pomegranate `#B4233C`, saffron `#E0A526`, ink `#14212B`, plus the derived surface `#F4F8F7`. Saffron is never used as a text color.
- Copy is sentence case with no all-caps labels. Actions keep one name throughout ("Add expense" → toast "Expense added"; "Set balance"; "Mark paid").
- Every animation is disabled under `prefers-reduced-motion` (`<MotionConfig reducedMotion="user">` plus explicit checks in `RollingNumber`).
- Commits stay local (no remote, never push). Commit messages follow the owner's writing-commit-messages skill, which means no AI-attribution trailers.
- Wildcard SPA route in Express 5: `app.get('/{*splat}', ...)`. Drizzle: `drizzle({ client: pool })`, with the migrator from `'drizzle-orm/node-postgres/migrator'`.

**Step conventions:** "Step 2–4" means running the task's test file with `npm test -w <package> -- <file>` and expecting it to FAIL, implementing what the Interfaces block describes, then running it again and expecting it to PASS. Every commit is `git add -A && git commit -m '<message>'` with the message shown. A new table means `npm run db:generate -w server` in the same task.

## Review Focus

1. **An expense dated before the first stored rate** (the owner backdates something) must still let the board load. The rate book falls back to the earliest rate instead of failing. Pinned in Task 3 (`converts dates before the first rate using the earliest`).
2. **A double tap or network retry on Save** must create exactly one expense, because the client-generated id makes the request idempotent. Pinned in Task 7 (server) and Task 15 (UI reuses the id).
3. **A bill due on the 31st or on Feb 29** falls on the last day of shorter months. Pinned in Task 9 (`occurrence` cases).
4. **Comma decimals typed on an AZ/RU phone keyboard** (`12,50`) are accepted by the UI, while more than 2 decimals gets a clear message. Pinned in Task 2 (`parseMoneyInput`) and Task 15.
5. **A to-do left open for several days** shows once with its original date, not duplicated, and disappears from later days once ticked. Pinned in Task 8 (`dayView` cases).

---

## File Structure

```
budget-tracker/
  package.json                 workspaces + root scripts
  tsconfig.base.json
  docker-compose.dev.yml       postgres:17-alpine on 5433, creates board + board_test
  docker/init.sql
  .env.example
  shared/src/{money,dates,schemas,types,index}.ts
  server/
    drizzle.config.ts
    src/config.ts  src/clock.ts  src/app.ts  src/index.ts  src/errors.ts
    src/db/{schema,client,migrate,seed}.ts
    src/auth/{password,sessions,limiter,routes}.ts
    src/fx/{cbar,ratebook,store}.ts
    src/accounts/{service,routes}.ts
    src/categories/routes.ts
    src/transactions/{service,routes}.ts
    src/days/{dayview,routes}.ts
    src/bills/{occurrence,service,routes}.ts
    src/board/{compute,routes}.ts
    src/reports/{spending,networth,routes}.ts
    src/jobs/index.ts
    test/{helpers.ts,global-setup.ts,fixtures/cbar-2026-12-04.xml,*.test.ts}
  web/
    vite.config.ts  index.html  scripts/{check-font,check-contrast}.ts
    src/main.tsx  src/styles/theme.css
    src/lib/{api,currency,queries,storage}.ts(x)
    src/app/{router,AppShell}.tsx
    src/components/{RollingNumber,WovenBar,CheckRow,BottomSheet,CurrencySwitch,Toast}.tsx
    src/features/{auth,board,transactions,accounts,settings,days,spending}/...
    e2e/*.spec.ts  playwright.config.ts
```

---

### Task 1: Workspace, Postgres and health endpoint

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `docker-compose.dev.yml`, `docker/init.sql`, `.env.example`, `.gitignore`
- Create: `shared/package.json`, `shared/src/index.ts`
- Create: `server/package.json`, `server/tsconfig.json`, `server/vitest.config.ts`, `server/drizzle.config.ts`, `server/src/{config,clock,errors,app,index}.ts`, `server/src/db/{client,schema,migrate}.ts`
- Test: `server/test/{global-setup,helpers}.ts`, `server/test/health.test.ts`

**Interfaces:**
- Produces:
  - `type Clock = { today(): string; now(): Date }`. `systemClock(tz: string, nowFn?: () => Date): Clock` uses `Intl.DateTimeFormat('en-CA', { timeZone })`, and `fixedClock(date: string): Clock & { advance(ms: number): void }` lives in `server/src/clock.ts`.
  - `type Db = NodePgDatabase<typeof schema>` and `createDb(url: string): { db: Db; pool: Pool }` (`server/src/db/client.ts`).
  - `type AppDeps = { db: Db; clock: Clock; passwordHash: string; secureCookies: boolean; fetchImpl: typeof fetch }` and `createApp(deps: AppDeps): express.Express` (`server/src/app.ts`).
  - `class HttpError extends Error { constructor(status: number, code: string, details?: unknown) }`. The error middleware maps `ZodError` → 400 `{ error: 'validation', issues }`, `HttpError` → `{ error: code }`, and anything else → 500 (`server/src/errors.ts`).
  - Test helpers (`server/test/helpers.ts`): `testDeps(overrides?)`, `resetDb(db)` (TRUNCATE every table CASCADE), and `TEST_PASSWORD = 'test-pass'` (hashed with cost 4).
- Root scripts: `db:up`, `dev`, `test` (`npm test -w shared && npm test -w server`, with web added in Task 12), `typecheck`. Workspaces are `shared` and `server` for now; `web` is added in Task 12. Server scripts: `dev` (`tsx watch src/index.ts`), `test` (`vitest run`), `db:generate` (`drizzle-kit generate`), `db:migrate` (`tsx src/db/migrate.ts`), `build` (`tsup src/index.ts --format esm --platform node --noExternal @board/shared`).

- [ ] **Step 1: Scaffold.** Set up npm workspaces `shared` and `server`, with `"type": "module"` everywhere. `shared` exports `./src/index.ts` directly, so there's no build step for it. In `docker-compose.dev.yml`, run `postgres:17-alpine` with user and password `board`, map port `5433:5432`, use a named volume, and mount `docker/init.sql` (`CREATE DATABASE board_test;`). `.env.example` holds `DATABASE_URL=postgres://board:board@localhost:5433/board`, `TEST_DATABASE_URL=postgres://board:board@localhost:5433/board_test`, `BOARD_PASSWORD_HASH=`, `APP_TZ=Asia/Baku`, `PORT=4000` and `COOKIE_SECURE=false`. `config.ts` loads the root `.env` through `process.loadEnvFile` when the file exists. `server/vitest.config.ts` sets `globalSetup: './test/global-setup.ts'` (which runs migrations on `TEST_DATABASE_URL`) and `fileParallelism: false`.

- [ ] **Step 2: Write the failing test** `server/test/health.test.ts`

```ts
it('GET /api/health reports the database is reachable', async () => {
  const res = await request(createApp(await testDeps())).get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ ok: true, db: true });
});
it('systemClock gives the Baku date, not the UTC date', () => {
  const clock = systemClock('Asia/Baku', () => new Date('2026-12-31T20:30:00Z'));
  expect(clock.today()).toBe('2027-01-01');
});
```

- [ ] **Step 3: Run it.** Run `npm run db:up && npm test -w server`. Expected: FAIL (createApp is missing).
- [ ] **Step 4: Implement** `createApp` with `express.json()`, `/api/health` (runs `select 1`) and the error middleware, plus `systemClock`/`fixedClock`. `schema.ts` starts empty except for a `meta` placeholder table so the first `db:generate` produces a migration.
- [ ] **Step 5: Run it.** Run `npm test -w server`. Expected: PASS.
- [ ] **Step 6: Commit.** `git add -A && git commit -m 'Scaffold workspaces, Postgres dev database and health endpoint'`

---

### Task 2: Shared money, dates and schemas

**Files:**
- Create: `shared/src/money.ts`, `shared/src/dates.ts`, `shared/src/schemas.ts`, `shared/src/types.ts`, `shared/vitest.config.ts`
- Test: `shared/test/money.test.ts`, `shared/test/dates.test.ts`, `shared/test/schemas.test.ts`

**Interfaces:**
- Produces (`money.ts`): `CURRENCIES` (the list above, `as const`), `type Currency`, `DISPLAY_CURRENCIES = ['USD','AZN'] as const`, `type DisplayCurrency`, `toMinor(major: string): number`, `fromMinor(minor: number): string`, `roundHalfAwayFromZero(x: number): number`, `formatMoney(minor: number, currency: Currency): string`, `parseMoneyInput(raw: string): string | null` (UI input → canonical positive `'12.50'`), `limitState(spentMinor: number, limitMinor: number): 'ok' | 'warn' | 'over'`.
- Produces (`dates.ts`): `monthOf(date: string): string`, `addDays(date: string, n: number): string`, `lastDayOfMonth(month: string): number`, `monthsBack(month: string, count: number): string[]` (oldest first, including `month`).
- Produces (`schemas.ts`, zod 4): `MoneyString` (`/^-?\d+(\.\d{1,2})?$/`), `PositiveMoneyString`, `IsoDate` (`z.iso.date()`), `Month` (`/^\d{4}-(0[1-9]|1[0-2])$/`), and the request schemas `AccountCreate`, `SetBalance`, `CategoryCreate`, `CategoryPatch`, `TransactionCreate`, `TransactionPatch`, `TransferCreate`, `CryptoMoveCreate`, `DayItemCreate`, `DayItemPatch`, `ReorderBody`, `NoteBody`, `BillCreate`, `BillPatch`, `BillPay`. Their fields are listed in the tasks that use them.
- Produces (`types.ts`): the response view types, each defined in the task that returns it and added here as it's written.

- [ ] **Step 1: Write failing tests**

```ts
// money.test.ts
expect(toMinor('12.5')).toBe(1250);
expect(toMinor('-3')).toBe(-300);
expect(() => toMinor('1.234')).toThrow();
expect(fromMinor(-1250)).toBe('-12.50');
expect(roundHalfAwayFromZero(2.5)).toBe(3);
expect(roundHalfAwayFromZero(-2.5)).toBe(-3);
expect(formatMoney(1243000, 'USD')).toBe('$12,430.00');
expect(formatMoney(-750, 'USD')).toBe('-$7.50');
expect(formatMoney(90000, 'AZN')).toBe('900.00 ₼');
expect(formatMoney(1200, 'EUR')).toBe('12.00 EUR');
expect(parseMoneyInput('12,50')).toBe('12.50');
expect(parseMoneyInput(' 1 234,5 ')).toBe('1234.50');
expect(parseMoneyInput('7')).toBe('7.00');
for (const bad of ['', 'abc', '1.234', '-5', '1,2,3']) expect(parseMoneyInput(bad)).toBeNull();
expect(limitState(79, 100)).toBe('ok');
expect(limitState(80, 100)).toBe('warn');
expect(limitState(100, 100)).toBe('over');
expect(limitState(1, 0)).toBe('over');
expect(limitState(0, 0)).toBe('ok');
// dates.test.ts
expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
expect(lastDayOfMonth('2028-02')).toBe(29);
expect(monthsBack('2027-02', 3)).toEqual(['2026-12', '2027-01', '2027-02']);
// schemas.test.ts
expect(MoneyString.safeParse('12.505').success).toBe(false);
expect(MoneyString.safeParse('12,5').success).toBe(false);
expect(MoneyString.safeParse('1e3').success).toBe(false);
expect(Month.safeParse('2026-13').success).toBe(false);
```

- [ ] **Step 2: Run** `npm test -w shared` (script `vitest run`). Expected: FAIL.
- [ ] **Step 3: Implement.** `toMinor` uses string splitting, never `parseFloat`. `formatMoney` groups with commas: USD gets a `$` prefix, AZN gets a ` ₼` suffix, and the rest get a ` CODE` suffix.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit.** `'Add shared money, date and validation helpers'`

---

### Task 3: Exchange rates (valyuta.com, then CBAR → rate book)

**Files:**
- Create: `server/src/fx/valyuta.ts`, `server/src/fx/cbar.ts`, `server/src/fx/ratebook.ts`, `server/src/fx/store.ts`; add the `fx_rates` table to `server/src/db/schema.ts`
- Create: `server/test/fixtures/cbar-2026-12-04.xml` (download `https://www.cbar.az/currencies/05.12.2026.xml` verbatim from a Mac in Azerbaijan or Georgia; its `ValCurs Date` is `04.12.2026`)
- Test: `server/test/fx.test.ts`

**Interfaces:**
- Table `fx_rates(date date, code text, azn_per_unit numeric(18,8) mode number)` with PK `(date, code)`.
- `parseCbarXml(xml: string): { date: string; rates: Partial<Record<Currency, number>> }` keeps only `CURRENCIES` and divides `Value` by the leading integer in `Nominal`.
- `cbarUrl(date: string): string`
- `type RateRow = { date: string; code: string; aznPerUnit: number }`, `class RatesMissingError extends HttpError` (503, `'rates_missing'`), and `createRateBook(rows: RateRow[]): RateBook` with `convert(minor: number, from: Currency, to: Currency, on: string): number`. It uses the latest rate on or before `on`, or the earliest rate if there's none before; AZN is always 1, and it throws `RatesMissingError` only when a needed code has no rows at all.
- `fetchValyutaRate(code: Currency, date: string, fetchImpl: typeof fetch): Promise<{ date: string; aznPerUnit: number }>` throws on a network error, an `error` key, or an empty `body`. Both of the last two come back with HTTP 200, so check the body, not the status.
- `syncRates(db: Db, date: string, fetchImpl: typeof fetch): Promise<{ date: string; source: 'valyuta' | 'cbar' }>` first asks valyuta.com for every currency except AZN. If any request fails, it falls back to the CBAR XML for the whole set. It upserts the rows and returns the bulletin date. `loadRateBook(db: Db): Promise<RateBook>`.

- [ ] **Step 1: Write failing tests**

```ts
const fixture = readFileSync(new URL('./fixtures/cbar-2026-12-04.xml', import.meta.url), 'utf8');
it('parses CBAR xml with nominals', () => {
  const p = parseCbarXml(fixture);
  expect(p.date).toBe('2026-12-04');
  expect(p.rates.USD).toBe(1.7);
  expect(p.rates.EUR).toBe(1.8383);
  expect(p.rates.RUB).toBeCloseTo(0.020481, 8);
  expect(p.rates).not.toHaveProperty('XAU');
});
it('builds the CBAR url', () => expect(cbarUrl('2026-12-05')).toBe('https://www.cbar.az/currencies/05.12.2026.xml'));
const book = createRateBook([
  { date: '2026-12-04', code: 'USD', aznPerUnit: 1.7 },
  { date: '2026-12-04', code: 'EUR', aznPerUnit: 1.8383 },
]);
it('converts through AZN with the latest rate on or before the date', () => {
  expect(book.convert(10000, 'USD', 'AZN', '2026-12-05')).toBe(17000);
  expect(book.convert(17000, 'AZN', 'USD', '2026-12-08')).toBe(10000);
  expect(book.convert(10000, 'EUR', 'USD', '2026-12-04')).toBe(10814);
  expect(createRateBook([]).convert(500, 'AZN', 'AZN', '2026-12-08')).toBe(500);
});
it('converts dates before the first rate using the earliest', () => {
  expect(book.convert(10000, 'USD', 'AZN', '2026-11-01')).toBe(17000);
});
it('throws RatesMissingError when a currency has no rates', () => {
  expect(() => createRateBook([]).convert(100, 'USD', 'AZN', '2026-12-08')).toThrow(RatesMissingError);
});
const valyutaOk = vi.fn(async (url: string) => {
  const code = url.split('/calculator/')[1].split('/')[0];
  const result = { USD: 1.7, EUR: 1.8383, GEL: 0.6563, TRY: 0.0333, RUB: 0.020481, GBP: 2.2031 }[code];
  return new Response(JSON.stringify({ body: [{ from: code, to: 'AZN', result, date: '2026-12-04', source: 'cbar' }], code: 200 }));
});
it('syncRates uses valyuta.com, stores the bulletin date and is idempotent', async () => {
  await syncRates(db, '2026-12-05', valyutaOk);
  expect(await syncRates(db, '2026-12-05', valyutaOk)).toEqual({ date: '2026-12-04', source: 'valyuta' });
  expect(valyutaOk).toHaveBeenCalledWith('https://valyuta.com/api/calculator/USD/AZN/2026-12-05');
  const rows = await db.select().from(fxRates).where(eq(fxRates.code, 'USD'));
  expect(rows).toEqual([{ date: '2026-12-04', code: 'USD', aznPerUnit: 1.7 }]);
});
it('falls back to the CBAR xml when valyuta.com fails', async () => {
  const fake = vi.fn(async (url: string) =>
    url.includes('valyuta.com') ? new Response(JSON.stringify({ body: [], code: 200 })) : new Response(fixture));
  expect(await syncRates(db, '2026-12-05', fake)).toEqual({ date: '2026-12-04', source: 'cbar' });
  expect(fake).toHaveBeenCalledWith('https://www.cbar.az/currencies/05.12.2026.xml');
});
```

- [ ] **Step 2: Run** `npm test -w server -- fx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Parse with a small regex over `<Valute Code="X">…<Nominal>…<Value>`, with no XML dependency. Run `npm run db:generate -w server` for the new table.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit.** `'Fetch official AZN rates and convert between currencies'`

---

### Task 4: Single-user login

**Files:**
- Create: `server/src/auth/{password,sessions,limiter,routes}.ts`, `server/scripts/hash-password.ts`; add the `sessions` table
- Test: `server/test/auth.test.ts`

**Interfaces:**
- Table `sessions(id uuid pk defaultRandom, token_hash text unique, expires_at timestamptz, created_at timestamptz default now)`.
- `hashPassword(pw: string, cost = 12): Promise<string>` and `verifyPassword(pw: string, hash: string): Promise<boolean>` (bcryptjs, which ships its own types).
- Cookie `board_session`: httpOnly, `sameSite: 'lax'`, `secure: deps.secureCookies`, 90 days. The DB stores the token as sha256 hex.
- `requireAuth(deps): RequestHandler` → 401 `{ error: 'unauthorized' }`. Every `/api/*` route except `/api/health` and `/api/auth/login` sits behind it.
- `createLoginLimiter(clock: Clock, max = 5, windowMs = 15 * 60_000)` keys on `req.ip`, and the 6th failure inside the window returns 429 `{ error: 'too_many_attempts' }`.
- Routes: `POST /api/auth/login { password }` → 204, `POST /api/auth/logout` → 204, `GET /api/auth/me` → `{ ok: true }`.
- Script: `npm run hash-password -w server -- '<password>'` prints a hash for `.env`.

- [ ] **Step 1: Write failing tests:** a wrong password gives 401 `invalid_password`; the right one gives 204 and `set-cookie` contains `board_session=` and `HttpOnly`; `me` without a cookie gives 401 and with the agent cookie gives 200; after logout, `me` gives 401; 5 wrong attempts then a 6th gives 429; after `clock.advance(91 days)`, `me` gives 401.
- [ ] **Step 2: Run** `npm test -w server -- auth`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add `loggedInAgent(app)` to `test/helpers.ts`; every later test uses it.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit.** `'Add single-user password login with sessions'`

---

### Task 5: Categories, limits and default seed

**Files:**
- Create: `server/src/categories/routes.ts`, `server/src/db/seed.ts`; add the `categories` table
- Test: `server/test/categories.test.ts`

**Interfaces:**
- Table `categories(id uuid pk, name text unique, kind enum category_kind('expense','income','system'), limit_minor bigint null, limit_currency text null, position int, archived bool default false)`.
- `CategoryCreate { name: string(1..40); kind: 'expense'|'income'; limitAmount?: PositiveMoneyString|null; limitCurrency?: 'USD'|'AZN'|null }`. Both limit fields are set or both are null. `CategoryPatch` is a partial of that plus `archived?: boolean`.
- View `CategoryView { id; name; kind; limitMinor: number|null; limitCurrency: DisplayCurrency|null; position; archived }`.
- `seedDefaults(db: Db): Promise<void>` is idempotent and inserts by name. Expense categories: Groceries, Eating out, Transport, Housing & utilities, Subscriptions, Health, Shopping, Entertainment, Travel, Gifts, Fees & taxes, Other. Income: Salary, Business, Crypto income, Other income. System: Unrecorded. Script: `npm run seed -w server`.
- `getUnrecordedId(db): Promise<string>`.
- Routes: `GET /api/categories` (archived ones only with `?all=1`, ordered by position), `POST`, `PATCH /:id`. System categories → 400 `system_category` on PATCH. A duplicate name → 409 `duplicate_name`.

- [ ] **Step 1: Write failing tests:** `seedDefaults` twice gives 17 rows; a POST with `limitAmount: '500', limitCurrency: 'AZN'` gives `limitMinor: 50000`; `limitAmount` without a currency gives 400; `limitCurrency: 'EUR'` gives 400; PATCH `archived: true` hides it from GET; PATCH Unrecorded gives 400.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit.** `'Add categories with USD or AZN monthly limits'`

---

### Task 6: Manual accounts and Set balance

**Files:**
- Create: `server/src/accounts/{service,routes}.ts`; add the `accounts` and `transactions` tables (the transactions table is used fully in Task 7)
- Test: `server/test/accounts.test.ts`

**Interfaces:**
- Table `accounts(id uuid pk, name text, type enum account_type('bank','cash'), currency text, opening_balance_minor bigint, opened_on date, archived bool default false, created_at)`.
- Table `transactions(id uuid pk, account_id fk, kind enum tx_kind('expense','income','transfer','correction','from_crypto','to_crypto'), amount_minor bigint, original_amount_minor bigint null, original_currency text null, category_id fk null, date date, note text default '', transfer_group_id uuid null, bill_id uuid null, bill_month text null, created_at)` with `uniqueIndex('tx_bill_month').on(t.billId, t.billMonth)`. The `bill_id` FK is added in Task 9.
- `balanceOf(db, accountId): Promise<number>` returns opening plus the sum of `amount_minor`.
- `AccountCreate { name; type: 'bank'|'cash'; currency: Currency; openingBalance: MoneyString }`, where `opened_on` = today. `SetBalance { balance: MoneyString; date: IsoDate }`.
- View `AccountView { id; name; type; currency; balanceMinor; archived; displayMinor?: number }`, where `displayMinor` is the balance converted at today's rate and is present only when `?currency=USD|AZN` is given.
- Routes: `GET /api/accounts[?currency=]`, `POST`, `PATCH /:id { name?, archived? }` (archiving with a non-zero balance → 409 `balance_not_zero`), and `POST /api/accounts/:id/set-balance` → `{ account: AccountView; correction: TransactionView|null }`.

- [ ] **Step 1: Write failing tests:** creating `Kapital AZN` with `openingBalance: '1500.00'` gives `balanceMinor: 150000`; after inserting -2000 and +5000 rows the balance is 153000; `set-balance '1450.00'` from 1500.00 creates a correction of -5000 in Unrecorded and the balance becomes 145000; `set-balance` to the same value gives `correction: null`; currency `XYZ` gives 400; type `crypto` gives 400; archiving with a balance gives 409.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit.** `'Add manual accounts with set balance corrections'`

---

### Task 7: Transactions, transfers and crypto moves

**Files:**
- Create: `server/src/transactions/{service,routes}.ts`
- Test: `server/test/transactions.test.ts`

**Interfaces:**
- `TransactionCreate { id?: uuid; accountId: uuid; kind: 'expense'|'income'; amount: PositiveMoneyString; categoryId: uuid; date: IsoDate; note?: string(0..500); originalAmount?: PositiveMoneyString; originalCurrency?: Currency }`. Both `original*` fields are given or both are omitted. The category kind must match the transaction kind.
- `TransferCreate { fromAccountId; toAccountId (≠ from); amountOut: PositiveMoneyString; amountIn: PositiveMoneyString; date; note? }` creates two rows sharing `transfer_group_id`.
- `CryptoMoveCreate { accountId; direction: 'from_crypto'|'to_crypto'; amount: PositiveMoneyString; date; note? }`
- `TransactionPatch { amount?; categoryId?; date?; note?; originalAmount?; originalCurrency? }`. It's rejected for `transfer` (400 `edit_transfer`).
- View `TransactionView { id; accountId; kind; amountMinor (signed); currency; originalAmountMinor|null; originalCurrency|null; categoryId|null; date; note; transferGroupId|null; billId|null; billMonth|null; displayMinor?: number }`, where `displayMinor` is converted at the row's date and is present only when `?currency=` is given.
- Routes: `GET /api/transactions?month&accountId&categoryId&kind&currency` (sorted by date desc, then created_at desc), `POST /api/transactions`, `POST /api/transfers`, `POST /api/crypto-moves`, `PATCH /api/transactions/:id`, `DELETE /api/transactions/:id` (deleting one side of a transfer deletes both). New rows on an archived account → 409 `account_archived`.
- Idempotency: a POST with an `id` that already exists returns 200 with the stored row and inserts nothing.

- [ ] **Step 1: Write failing tests**

```ts
it('stores an expense as a negative amount', async () => { /* POST amount '12.50' → amountMinor -1250 */ });
it('creates one row when the same id is posted twice', async () => {
  const body = { id: randomUUID(), accountId, kind: 'expense', amount: '12.50', categoryId: groceries, date: '2026-12-08' };
  expect((await agent.post('/api/transactions').send(body)).status).toBe(201);
  expect((await agent.post('/api/transactions').send(body)).status).toBe(200);
  expect((await agent.get('/api/transactions?month=2026-12')).body).toHaveLength(1);
});
it('rejects an income category on an expense', ...);           // 400
it('requires both original amount and currency', ...);         // 400
it('records from_crypto as +169000 with no category', ...);
it('records a transfer as a linked pair and deletes both', ...); // amountOut '170' AZN → -17000, amountIn '100' USD → +10000
it('rejects a transfer to the same account', ...);             // 400
it('filters by month, account, category and kind', ...);
it('refuses to edit a transfer', ...);                         // 400 edit_transfer
```

- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit.** `'Add expenses, income, transfers and crypto moves'`

---

### Task 8: Daily checklist and note

**Files:**
- Create: `server/src/days/{dayview,routes}.ts`; add the `day_items` and `day_notes` tables
- Test: `server/test/dayview.test.ts`, `server/test/days.test.ts`

**Interfaces:**
- Table `day_items(id uuid pk, created_for date, text text, completed_on date null, position int, created_at)` and table `day_notes(date date pk, body text, updated_at)`.
- `type DayItem = { id; createdFor; text; completedOn: string|null; position }`. View `DayItemView = { id; text; done: boolean; carriedFrom: string|null }`.
- `dayView(items: DayItem[], date: string, today: string): DayItemView[]`. Own items are those with `createdFor === date`. Carried items have `createdFor < date`, `date <= today`, and (`completedOn === null` or `completedOn >= date`). Any shown item (own or carried) is done only if `completedOn === date`, so an item ticked on a later day still shows open on the days it was pending. Carried items come first (by `createdFor`, then `position`), followed by own items by position. For a future date, only its own items are shown.
- Routes: `GET /api/days/:date` → `{ date; items: DayItemView[]; note: string }`; `POST /api/days/:date/items { text: string(1..200) }` (position = max + 1); `PATCH /api/day-items/:id { text?; done?: boolean; on?: IsoDate }` (`done: true` sets `completed_on = on ?? today`, `done: false` sets null); `DELETE /api/day-items/:id`; `POST /api/days/:date/reorder { ids: uuid[] }`; `PUT /api/days/:date/note { body: string(0..5000) }` (an empty body deletes the note).

- [ ] **Step 1: Write failing tests** (`dayview.test.ts`)

```ts
const items = [
  { id: 'a', createdFor: '2026-12-05', text: 'Renew domain', completedOn: null, position: 0 },
  { id: 'b', createdFor: '2026-12-08', text: 'Gym', completedOn: null, position: 0 },
  { id: 'c', createdFor: '2026-12-07', text: 'Call supplier', completedOn: '2026-12-07', position: 1 },
  { id: 'd', createdFor: '2026-12-06', text: 'Pay rent', completedOn: '2026-12-08', position: 0 },
];
const ids = (v) => v.map((i) => `${i.id}:${i.done ? 'x' : 'o'}:${i.carriedFrom ?? '-'}`);
expect(ids(dayView(items, '2026-12-08', '2026-12-08'))).toEqual(['a:o:2026-12-05', 'd:x:2026-12-06', 'b:o:-']);
expect(ids(dayView(items, '2026-12-07', '2026-12-08'))).toEqual(['a:o:2026-12-05', 'd:o:2026-12-06', 'c:x:-']);
expect(ids(dayView(items, '2026-12-09', '2026-12-08'))).toEqual([]);
expect(ids(dayView(items, '2026-12-09', '2026-12-09'))).toEqual(['a:o:2026-12-05', 'b:o:2026-12-08']);
```
  Then `days.test.ts`: adding two items and reordering them returns the new order; `PATCH done: true` with `on: '2026-12-08'` makes it show done on the 8th and absent on the 9th; `PUT` note then `GET` returns it; an empty note gives `''`.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit.** `'Add daily checklist with carry-over and daily note'`

---

### Task 9: Bills and the monthly checklist

**Files:**
- Create: `server/src/bills/{occurrence,service,routes}.ts`; add the `bills` table and the `transactions.bill_id` FK; extend `seed.ts`
- Test: `server/test/occurrence.test.ts`, `server/test/bills.test.ts`

**Interfaces:**
- Table `bills(id uuid pk, name text, amount_minor bigint, currency text, category_id fk, account_id fk null, cadence enum bill_cadence('monthly','yearly'), due_day int 1..31, due_month int null 1..12, active bool default true, created_at)`.
- `BillCreate { name; amount: PositiveMoneyString; currency: Currency; categoryId; accountId?: uuid|null; cadence; dueDay: 1..31; dueMonth?: 1..12 }`. `dueMonth` is required when yearly and must be absent when monthly. `BillPatch` is a partial of that plus `active?`.
- `occurrence(bill: { cadence; dueDay; dueMonth: number|null }, month: string): string | null` clamps `dueDay` to `lastDayOfMonth`.
- View `ChecklistItem { billId; name; amountMinor; currency; categoryId; accountId|null; dueDate; paid: { transactionId; accountId; amountMinor; currency; date } | null }`, sorted by `dueDate`.
- `checklistFor(db, month): Promise<ChecklistItem[]>`
- Routes: `GET/POST/PATCH /api/bills`; `GET /api/bills/checklist?month=YYYY-MM`; `POST /api/bills/:id/pay { month; accountId; amount?: PositiveMoneyString /* in the ACCOUNT's currency */; date?: IsoDate }` creates an `expense` with `bill_id`/`bill_month`. The default date is `occurrence` or today, whichever is earlier. When `amount` is omitted it defaults to the bill amount converted into the account currency on that date. `original*` is set to the bill amount and currency whenever those differ from the account's. Paying twice → 409 `already_paid`; a month with no occurrence → 400 `not_due_this_month`. `DELETE /api/bills/:id/pay?month=YYYY-MM` deletes that expense.
- `seedDefaults` also inserts, if missing by name, Claude (`100.00 USD`, monthly, day 1, Subscriptions) and Spotify (`7.50 USD`, monthly, day 1, Subscriptions), with no account.

- [ ] **Step 1: Write failing tests**

```ts
const monthly31 = { cadence: 'monthly', dueDay: 31, dueMonth: null };
expect(occurrence(monthly31, '2026-11')).toBe('2026-11-30');
expect(occurrence(monthly31, '2027-02')).toBe('2027-02-28');
expect(occurrence(monthly31, '2028-02')).toBe('2028-02-29');
expect(occurrence({ cadence: 'yearly', dueDay: 29, dueMonth: 2 }, '2027-02')).toBe('2027-02-28');
expect(occurrence({ cadence: 'yearly', dueDay: 10, dueMonth: 3 }, '2026-12')).toBeNull();
```
  Then `bills.test.ts` (rates seeded with USD 1.7): the checklist for 2026-12 lists the seeded Claude and Spotify unpaid; paying Claude from an AZN account creates `amountMinor: -17000` with `originalAmountMinor: 10000, originalCurrency: 'USD'` and the checklist shows it paid; paying again gives 409; DELETE pay makes `paid` null and removes the transaction; paying a yearly bill in a month it doesn't fall in gives 400; a yearly bill without `dueMonth` gives 400.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit.** `'Add recurring bills and monthly bills checklist'`

---

### Task 10: Board summary (limits, left to spend, coming up, net worth)

**Files:**
- Create: `server/src/board/{compute,routes}.ts`
- Test: `server/test/board-compute.test.ts`, `server/test/board.test.ts`

**Interfaces:**
- `computeLimits(input: { categories: CategoryView[]; expenses: { categoryId: string; amountMinor: number /* positive */; currency: Currency; date: string }[]; unpaidBills: { categoryId: string; amountMinor: number; currency: Currency }[]; rates: RateBook; today: string }): LimitView[]`. It only covers categories with a limit. Each expense converts into the limit currency at its own date, and bills convert at `today`.
- `LimitView { categoryId; name; limitMinor; currency: DisplayCurrency; spentMinor; unpaidBillsMinor; remainingMinor /* limit − spent − unpaid, may be negative */; ratio /* spent/limit */; state }`
- `leftToSpend(limits: LimitView[], rates: RateBook, display: DisplayCurrency, today: string): number` sums `remainingMinor` converted at today's rate, keeping negatives.
- `comingUp(items: ChecklistItem[], today: string): (ChecklistItem & { overdue: boolean })[]` returns unpaid items with `dueDate <= today + 30`, where `overdue` means `dueDate < today`, sorted by `dueDate`.
- `netWorth(accounts: AccountView[], rates: RateBook, display: DisplayCurrency, today: string): { totalMinor; banksMinor; cryptoMinor: 0 }` excludes archived accounts.
- `GET /api/board?currency=USD|AZN` → `BoardView { today; month; currency; netWorth: { totalMinor; banksMinor; cryptoMinor; changeMonthMinor: number|null }; limits: LimitView[]; leftToSpendMinor; comingUp; bills: { paid: number; total: number } }`. Expenses are `kind = 'expense'` in the current month only, and unpaid bills come from the current month's checklist. `changeMonthMinor` is the current total minus the snapshot on the last day of the previous month, or null if that snapshot doesn't exist (the table comes from Task 11; until then it returns null).

- [ ] **Step 1: Write failing tests** (`board-compute.test.ts`, rate book USD 1.7)

```ts
const limits = computeLimits({
  categories: [
    { id: 'g', name: 'Groceries', kind: 'expense', limitMinor: 50000, limitCurrency: 'AZN', position: 0, archived: false },
    { id: 's', name: 'Subscriptions', kind: 'expense', limitMinor: 5000, limitCurrency: 'USD', position: 1, archived: false },
    { id: 'o', name: 'Other', kind: 'expense', limitMinor: null, limitCurrency: null, position: 2, archived: false },
  ],
  expenses: [
    { categoryId: 'g', amountMinor: 42000, currency: 'AZN', date: '2026-12-03' },
    { categoryId: 's', amountMinor: 8500, currency: 'AZN', date: '2026-12-04' },
    { categoryId: 'o', amountMinor: 999, currency: 'AZN', date: '2026-12-04' },
  ],
  unpaidBills: [{ categoryId: 's', amountMinor: 750, currency: 'USD' }],
  rates: book, today: '2026-12-08',
});
expect(limits.map((l) => [l.categoryId, l.spentMinor, l.remainingMinor, l.state])).toEqual([
  ['g', 42000, 8000, 'warn'],
  ['s', 5000, -750, 'over'],
]);
expect(leftToSpend(limits, book, 'USD', '2026-12-08')).toBe(3956);
expect(comingUp([/* unpaid due 12-05, unpaid due 12-15, paid due 12-01, unpaid due 2027-01-20 */], '2026-12-08')
  .map((i) => [i.dueDate, i.overdue])).toEqual([['2026-12-05', true], ['2026-12-15', false]]);
```
  Then `board.test.ts`: through the API, a from_crypto move and a transfer leave `limits` and `leftToSpendMinor` unchanged; with no rates stored, an account in USD with display AZN gives 503 `rates_missing`; `bills` counts paid and total.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit.** `'Add board summary with limits, left to spend and net worth'`

---

### Task 11: Spending report, net worth history and scheduled jobs

**Files:**
- Create: `server/src/reports/{spending,networth,routes}.ts`, `server/src/jobs/index.ts`; add the `networth_snapshots` table; wire up `server/src/index.ts`
- Test: `server/test/reports.test.ts`, `server/test/jobs.test.ts`

**Interfaces:**
- Table `networth_snapshots(date date pk, total_usd_minor bigint, banks_usd_minor bigint, crypto_usd_minor bigint)`.
- `takeSnapshot(db, rates: RateBook, today: string): Promise<void>` upserts.
- `GET /api/spending?currency&months=1..24` (default 6) → `SpendingView { months: string[]; categories: { categoryId; name; totals: number[] }[]; totals: number[] }`. It counts expenses only, converts each at its own date, and leaves out categories that are zero in every month.
- `GET /api/networth?currency&days=1..730` (default 365) → `{ date; totalMinor }[]`, each converted from USD at that date's rate.
- `startJobs(deps: AppDeps, schedule: (expr: string, fn: () => Promise<void>, opts: { timezone: string }) => unknown = cron.schedule): Promise<void>` runs once at startup (`syncRates(today)` if there's no row for today, then `takeSnapshot`), then registers `'15 10 * * *'` (rates) and `'55 23 * * *'` (snapshot) with `{ timezone: APP_TZ }`. Errors are logged and never crash the server.
- `index.ts` builds the config, `createDb`, runs `migrate`, then `seedDefaults`, `createApp`, `startJobs`, and `listen(PORT)`.

- Board wiring: `GET /api/board` now fills in `netWorth.changeMonthMinor` from the snapshot dated on the last day of the previous month.

- [ ] **Step 1: Write failing tests:** spending over 2 months with an AZN and a USD expense, in display `AZN`, gives the exact totals (USD 10000 → AZN 17000); `takeSnapshot` twice on the same day leaves 1 row; with a snapshot of `2026-11-30` at a total of 10000 and a current total of 12000 USD, `/api/board?currency=USD` gives `changeMonthMinor: 2000`; `/api/networth?currency=AZN` converts the snapshot's `total_usd_minor` of 10000 into 17000; `startJobs` with a fake `schedule` and a fake `fetchImpl` registers both expressions with `timezone: 'Asia/Baku'`, stores the rates and writes today's snapshot; a failing fetch is logged and `startJobs` still resolves.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Manual check.** Run `cp .env.example .env`, put a hash from `npm run hash-password -w server -- 'dev-pass'` into it, run `npm run dev -w server`, then `curl -s localhost:4000/api/health` → `{"ok":true,"db":true}`. Check the log: rates were synced for today. Since node-cron 4's docs only mention `start()` for background tasks, confirm the scheduled task is active by temporarily scheduling `'* * * * *'` and watching it fire once, then revert that change.
- [ ] **Step 6: Commit.** `'Add spending report, net worth history and scheduled jobs'`

---

### Task 12: Web shell (tokens, font, API client, login, currency switch)

**Files:**
- Create: `web/package.json`, `web/vite.config.ts` (react + `@tailwindcss/vite` plugins, `/api` proxy → `http://localhost:4000`), `web/vitest.config.ts` (jsdom), `web/index.html`, `web/src/main.tsx`, `web/src/styles/theme.css`, `web/src/lib/{api,currency,storage}.ts(x)`, `web/src/app/{router,AppShell}.tsx`, `web/src/components/CurrencySwitch.tsx`, `web/src/features/auth/LoginPage.tsx`, `web/scripts/check-font.ts`
- Test: `web/src/lib/currency.test.tsx`, `web/src/lib/api.test.ts`, `web/src/features/auth/LoginPage.test.tsx`

**Interfaces:**
- Add `web` to the root workspaces and to the root `test` script.
- `theme.css`: `@import 'tailwindcss';` then `@theme { --color-caspian: #0E3B43; --color-seaglass: #DCEBE8; --color-pomegranate: #B4233C; --color-saffron: #E0A526; --color-ink: #14212B; --color-surface: #F4F8F7; --font-sans: 'Geologica Variable', system-ui, sans-serif; }`. The body gets `font-variant-numeric: tabular-nums` on every amount (a `.num` utility).
- `api<T>(path: string, init?: { method?; body?: unknown }): Promise<T>` sends `credentials: 'include'` and JSON, and throws `ApiError { status; code; issues? }`. On 401 it calls `setUnauthorizedHandler(fn)`'s handler, which the router sets to navigate to `/login`.
- `CurrencyProvider` and `useCurrency(): { currency: DisplayCurrency; setCurrency(c): void }` persist in localStorage under `'board.currency'`, defaulting to `'USD'`.
- Router (`createBrowserRouter`, `RouterProvider` from `'react-router'`): `/login`, and under `AppShell` the routes `/` (board), `/transactions`, `/days`, `/accounts`, `/spending` and `/settings`. Pages beyond the board are placeholders until their tasks.
- `AppShell`: a top bar (`CurrencySwitch` on the left, today's date as "Tue, Dec 8" on the right), a bottom nav (Board, Transactions, Days, Accounts, More → Spending and Settings), and an "Add expense" floating button (it opens the sheet from Task 15; a no-op until then). Wrapped in `<MotionConfig reducedMotion="user">` and a `QueryClientProvider` with `placeholderData: keepPreviousData` as the default, so numbers roll instead of blanking when the currency changes.
- `check-font.ts` (run with `npx tsx`) uses `fontkit` to open the Geologica `latin` and `latin-ext` woff2 files from `@fontsource-variable/geologica/files/`, asserts `hasGlyphForCodePoint` for `ə ğ ı ş ç ö ü Ə Ğ İ Ş Ç Ö Ü`, and asserts `'tnum'` is among `availableFeatures`. **If tnum is missing, switch to `@fontsource-variable/onest`** (the same check must pass) and update `--font-sans`.

- [ ] **Step 1: Write failing tests:** the currency defaults to `USD`, `setCurrency('AZN')` stores `'AZN'` in localStorage, and a remount reads it back; `api` on a 401 calls the unauthorized handler and throws `ApiError` with `status: 401`; on a 401 from login, `LoginPage` shows "Wrong password. Try again." and on 204 navigates to `/`.
- [ ] **Step 2: Run** `npm test -w web`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test -w web && npx tsx web/scripts/check-font.ts`. Expected: PASS, and the script prints `font ok`.
- [ ] **Step 5: Commit.** `'Add web shell with Caspian tokens, login and currency switch'`

---

### Task 13: Motion components

**Files:**
- Create: `web/src/components/{RollingNumber,WovenBar,CheckRow,BottomSheet,Toast}.tsx`, `web/src/lib/useKnitOnce.ts`
- Test: `web/src/components/components.test.tsx`

**Interfaces:**
- `RollingNumber({ minor: number; currency: Currency; className? })`: a `useSpring` value whose `.set(minor)` runs on change, with `useTransform` → `formatMoney(Math.round(v), currency)`. When `useReducedMotion()` is true it renders `formatMoney(minor, currency)` directly. It has `aria-live="polite"` with the final value in `aria-label`.
- `WovenBar({ spentMinor; limitMinor; knit: boolean; label: string })`: `role="progressbar"`, `aria-valuemin=0`, `aria-valuemax=100`, `aria-valuenow = min(100, round(ratio * 100))`, `data-state = limitState(...)`. The fill is a repeating inline-SVG ◆◇ motif used as a CSS mask over a background of caspian (ok), saffron (warn) or pomegranate (over). When `knit` is true the motif is revealed one segment at a time (a stagger of 12 segments, 40 ms apart). It's static under reduced motion.
- `useKnitOnce(): boolean` returns true on the first call per browser session (`sessionStorage 'board.knitted'`).
- `CheckRow({ checked; onToggle(): void; label: string; meta?: ReactNode; tag?: string })`: a button with `role="checkbox"` and `aria-checked`. When toggled on, the check path draws (`pathLength` 0 → 1, 220 ms), the label gets a strike-through, and the row settles (`layout`).
- `BottomSheet({ open; onClose; title; children })`: `role="dialog"` with `aria-modal`, closes on Escape and on a backdrop tap, focuses the first input on open, slides up through `AnimatePresence`, and never uses browser `confirm`/`alert`.
- `Toast`: `useToast(): (message: string) => void`, shown for 2.5 s.

- [ ] **Step 1: Write failing tests:** with `matchMedia` mocked to reduce motion, `RollingNumber` with `minor` 1243000 USD shows `$12,430.00`, and after rerendering with 2113100 AZN shows `21,131.00 ₼`; `WovenBar` 420/500 has `data-state="warn"` and `aria-valuenow="84"`, and 600/500 has `"over"` and `"100"`; `useKnitOnce` returns true then false; `CheckRow` click calls `onToggle` and has `aria-checked="false"` before; `BottomSheet` Escape calls `onClose`.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit.** `'Add rolling number, woven limit bar, check row and bottom sheet'`

---

### Task 14: Board screen

**Files:**
- Create: `web/src/lib/queries.ts`, `web/src/features/board/{BoardPage,NetWorthBand,TodayList,BillsChecklist,PayBillSheet,LimitsList}.tsx`
- Test: `web/src/features/board/BoardPage.test.tsx`

**Interfaces:**
- `queries.ts`: `useBoard(currency)`, `useDay(date)`, `useChecklist(month)`, `useAccounts()`, `useCategories()`, plus mutation hooks `useAddDayItem`, `useToggleDayItem`, `useSaveNote`, `usePayBill` and `useUnpayBill`, each invalidating `['board']` and its own key.
- Layout, top to bottom:
  - `NetWorthBand`: a full-width caspian band with a large `RollingNumber`, the month's change (▲/▼, null hidden), and "Banks X" and "Crypto X" on one line with no middle dot (two spans with a gap).
  - `TodayList`: `CheckRow`s, carried items tagged "from Dec 7", an inline "Add a to-do" input (Enter adds it), and a note textarea saved 600 ms after typing stops.
  - `BillsChecklist`: titled "December bills" with "1 of 4 paid". Unpaid bills past their due date get the meta "Overdue" in pomegranate. Ticking opens `PayBillSheet`, where the account is prefilled with the bill account or the last used one. If the account currency equals the bill currency, the amount is prefilled with the bill amount; otherwise the amount is left blank with the placeholder "Converted at today's rate" and is omitted from the request, so the server converts. "Mark paid" → `POST pay` → toast "Marked paid". Unticking calls `DELETE pay`.
  - `ComingUp`: one compact line per `comingUp` item from **next** month (this month's items are already in the checklist), e.g. "Jan 1 Claude 100.00 USD". It's hidden when empty.
  - `LimitsList`: a `WovenBar` per limit labeled "Groceries 420.00 / 500.00 ₼", with `knit = useKnitOnce()`.
  - "Left to spend until Dec 31" with a `RollingNumber` that turns pomegranate when negative.
- Empty states: "No to-dos yet. Add the first one for today.", "No bills yet. Add them in Settings.", "No limits set. Add one in Settings."

- [ ] **Step 1: Write failing tests** with `api` mocked by `vi.mock('../../lib/api')`, returning a `BoardView` fixture (net worth 1243000 USD), a day with one carried item, and one USD account: it renders `$12,430.00`; it renders the tag `from Dec 7`; ticking the unpaid Claude bill (100.00 USD) with the USD account selected opens a dialog whose amount field shows `100.00`; with no limits it shows the limits empty-state text.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit.** `'Add board screen with today, bills, limits and net worth'`

---

### Task 15: Quick add and the transactions screen

**Files:**
- Create: `web/src/features/transactions/{QuickAddSheet,TransactionForm,TransactionsPage}.tsx`
- Test: `web/src/features/transactions/QuickAddSheet.test.tsx`, `TransactionsPage.test.tsx`

**Interfaces:**
- `QuickAddSheet({ open; onClose })` is opened by the shell's "Add expense" button. It has a segmented control (Expense | Income), an amount field (`inputMode="decimal"`, run through `parseMoneyInput`), category chips (the last 5 used first, from localStorage `'board.recentCategories'`), "Paid from" (an account select remembering `'board.lastAccount'`), and optional fields behind "More": date (default today), note, and "Paid in another currency" (amount + currency). The request `id` comes from `crypto.randomUUID()` **when the sheet opens** and is reused on retry. Save is disabled while pending. On success the toast says "Expense added" or "Income added".
- `TransactionsPage`: filters for month (default current), account, category and kind; rows grouped by date showing the amount in the account currency and, if different, the selected currency underneath. Tapping a row opens `TransactionForm` in edit mode, which has Save and "Delete expense" (deleting requires a second tap on "Tap again to delete").

- [ ] **Step 1: Write failing tests:** typing `12,50`, picking Groceries and saving posts `amount: '12.50'`; `1.234` shows "Use up to 2 decimals." and Save is disabled; double-clicking Save results in one `api` call; after a rejected save, a second save posts the **same** `id`; changing the month filter refetches with `?month=2026-11`.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit.** `'Add quick add sheet and transactions screen'`

---

### Task 16: Accounts and settings screens

**Files:**
- Create: `web/src/features/accounts/{AccountsPage,AccountSheet,SetBalanceSheet,MoveMoneySheet}.tsx`, `web/src/features/settings/{SettingsPage,CategoryLimitsList,BillsList,BillSheet}.tsx`
- Test: `web/src/features/accounts/AccountsPage.test.tsx`, `web/src/features/settings/SettingsPage.test.tsx`

**Interfaces:**
- `AccountsPage`: a list of accounts with their balance in the account currency and, under it, the selected currency. Actions: "New account", "Set balance" (shows the current balance, takes the real one, previews "Records −50.00 ₼ as Unrecorded" or "Balance already matches"), "Move money" (tabs: Between accounts → `POST /api/transfers` with two amounts when the currencies differ, one when they match; From crypto; To crypto), and "Archive" (shown only when the balance is 0). A "Crypto wallets arrive in the next update." placeholder row is visible only if there are no accounts.
- `SettingsPage`: Categories & limits (rename; limit amount with a USD/AZN toggle; "Remove limit"; archive) and Bills (a list with cadence and due date, plus `BillSheet` for create and edit: name, amount, currency, category, default account, Monthly/Yearly, due day, and due month shown only when Yearly).

- [ ] **Step 1: Write failing tests:** Set balance from 1500.00 to `1450` shows the preview `Records −50.00 ₼ as Unrecorded`; saving a limit of `500` with USD selected posts `{ limitAmount: '500.00', limitCurrency: 'USD' }`; switching a bill to Yearly reveals the due month field and saving without it shows "Pick the month it's due."
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit.** `'Add accounts, move money and settings screens'`

---

### Task 17: Days and spending screens

**Files:**
- Create: `web/src/features/days/DaysPage.tsx`, `web/src/features/spending/{SpendingPage,charts}.tsx`
- Test: `web/src/features/spending/charts.test.ts`, `web/src/features/days/DaysPage.test.tsx`

**Interfaces:**
- `DaysPage`: previous/next day buttons and a date input; the `dayView` list, where the own items can be reordered with `Reorder.Group`/`Reorder.Item` (→ `POST reorder` on drop) and ticking sends `on: <viewed date>`; and the note. Future days show "Plan ahead: add to-dos for this day."
- `charts.ts` (pure): `linePath(points: { x: number; y: number }[], width: number, height: number): string` maps x from `[minX, maxX]` to `[0, width]` (a single x maps to 0) and y from `[min(0, minY), maxY]` to `[height, 0]` (if that range is empty, y maps to `height`), then joins the points with `M`/`L` commands rounded to integers. `stackColumns(totals: number[][] /* [column][segment] */, height: number): { y: number; h: number }[][]` scales so the largest column sum fills `height`, with segments stacked bottom-up.
- `SpendingPage`: a month picker; a breakdown of the month by category (thin horizontal bars sorted by amount, plain rather than woven, because the woven motif is reserved for limits); a 6- or 12-month toggle with stacked SVG columns; and the net worth line from `/api/networth`. Each chart has an accessible `<title>` and a table fallback (visually hidden).

- [ ] **Step 1: Write failing tests**

```ts
expect(linePath([{ x: 0, y: 0 }, { x: 1, y: 10 }], 100, 50)).toBe('M0,50 L100,0');
expect(linePath([{ x: 0, y: 5 }], 100, 50)).toBe('M0,0');
expect(linePath([{ x: 0, y: 0 }, { x: 2, y: 0 }], 100, 50)).toBe('M0,50 L100,50');
expect(stackColumns([[10, 30], [20, 0]], 100)).toEqual([[{ y: 75, h: 25 }, { y: 0, h: 75 }], [{ y: 50, h: 50 }, { y: 50, h: 0 }]]);
```
  Then in `DaysPage`, ticking an item while viewing 2026-12-07 sends `{ done: true, on: '2026-12-07' }`.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit.** `'Add days and spending screens with charts'`

---

### Task 18: End-to-end on a phone viewport, design critique, README

**Files:**
- Create: `web/playwright.config.ts`, `web/e2e/{board,setup}.spec.ts`, `server/scripts/e2e-reset.ts`, `web/scripts/check-contrast.ts`, `README.md`

**Interfaces:**
- `e2e-reset.ts` truncates `board_test`, seeds the defaults and inserts the CBAR fixture rates under today's date.
- Root script `e2e` runs the reset, then starts the server (`DATABASE_URL=$TEST_DATABASE_URL`, port 4100) and web (proxying to 4100), then `playwright test`. Projects: `devices['iPhone 13']`, plus a second one with `reducedMotion: 'reduce'`.
- `check-contrast.ts` asserts a WCAG ratio ≥ 4.5 for ink on sea glass, ink on surface, white on caspian and pomegranate on surface. It also walks `web/src` with `fs` and fails if any file contains `text-saffron`.

- [ ] **Step 1: Write the e2e spec:** log in, then create "Kapital AZN" with 1500.00; quick add an expense of `12,50` in Groceries paid from Kapital, see the "Expense added" toast and the row in Transactions; set a 500 AZN Groceries limit and see a woven bar on the board; add the to-do "Gym" and tick it; switch to AZN and see the net worth text change to end with `₼`; Set balance to 1400.00 and see an Unrecorded correction. In each step take a screenshot to `web/e2e/screenshots/<step>.png`.
- [ ] **Step 2: Run** `npm run e2e`. Expected: PASS in both projects.
- [ ] **Step 3: Contrast.** Run `npx tsx web/scripts/check-contrast.ts`. Expected: `contrast ok`.
- [ ] **Step 4: Design critique.** Open each screenshot and check it against the spec's "Visual design" section and the frontend-design rules: one bold element (the band and the woven bars); no all-caps labels or eyebrow labels; no middle-dot meta strings; no identical card grid with grey shadows; amounts in tabular figures; Azerbaijani letters rendering in notes (add the to-do "Ödəniş — Şəki" in the spec). Fix what's off, re-run e2e, and commit the fixes.
- [ ] **Step 5: README:** `npm i`, `npm run db:up`, `cp .env.example .env`, `npm run hash-password -w server -- '…'` into `.env`, `npm run db:migrate -w server`, `npm run seed -w server`, `npm run dev`, then open `http://localhost:5173`; tests (`npm test`, `npm run e2e`). Note that crypto wallets come in plan 2 and deploy in plan 3.
- [ ] **Step 6: Final verification.** Run `npm run typecheck && npm test && npm run e2e`. Expected: all green.
- [ ] **Step 7: Commit.** `'Add phone-viewport end-to-end tests, contrast check and README'`
