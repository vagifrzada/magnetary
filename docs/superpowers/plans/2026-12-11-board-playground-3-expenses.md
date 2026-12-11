# Board Playground, Phase 3: Expenses (Bill Templates, Stored Month Lists, Month Notes and Analytics) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expenses runs on the Phase 2 list toolkit: the owner's bills are a template with a schedule and an on/off switch per bill; each month's bills are a stored list (past months as history, future months as previews) with one-off bills, dropped bills and a markdown note; ticking still pays through Money's `insertTransaction`; and the Analytics tab draws all seven charts of the mockup for any month, in USD or AZN.

**Architecture:** `bills` stays the template table (it gains `active_from` and `archived_at` and loses `active`). A new `month_bills` table holds each month's rows, copied from the bills by Phase 2's `ensurePeriod` through a `billsStore` (the toolkit's second user after Checklist), plus one-offs; `transactions.month_bill_id` links each payment to its row. `month_notes` holds the month notes. Analytics is one call, `GET /api/expenses/analytics`, built from pure chart functions that the Home pace and spent tiles reuse. The web gets the month switcher on both tabs, the bills pages, and hand-drawn SVG charts.

**Tech Stack:** As in Phases 1 and 2 (Express 5, Drizzle 0.45 on Postgres 17, zod 4, React 19, React Router 8, TanStack Query 5, Motion, Tailwind 4, Vitest, Playwright). No new dependency (D8 says why).

**Spec:** `docs/superpowers/specs/2026-12-11-board-playground-design.md`: "Shared toolkit", "Expenses module", "Home" (tiles 4, 6, 7), "Visual design". `docs/superpowers/specs/2026-12-08-budget-tracker-design.md` stays the authority for what the new design doesn't change. Contracts: the "Interfaces for later phases" sections of `docs/superpowers/plans/2026-12-11-board-playground-1-foundation.md` and `docs/superpowers/plans/2026-12-11-board-playground-2-checklist.md` (its decisions D1–D9 too). Mockup: `.superpowers/brainstorm/89697-1797005179/content/analytics.html` (and `dashboard.html` for the bills tile). Plan against those plans, not against a half-built tree.

**Execution:** strictly sequential on `feat/playground`, after Phase 2 has landed and before Phase 4, one fresh implementer per task, each starting from the previous task's commit.

## Global Constraints

- TypeScript in every package, single quotes, 120 columns (`.prettierrc.json`). No new dependency.
- Commits: one plain sentence saying what changed and why. No AI-attribution trailers of any kind: no `Co-Authored-By`, no "Generated with". Never push. Never create or commit a `.env`. Stage only the files the task changed (`git add <paths>`, never `git add -A`): other plan files may sit untracked in the tree.
- Tests never call the network: server tests build apps with `createApp(await testDeps(), testModules())`, web tests use `mockApi` (an unrouted request fails), e2e uses the crypto stub on :4200.
- Migrations: this phase adds `0004_expenses_bill_switch`, `0005_expenses_drop_bill_active`, `0006_expenses_month_lists` and `0007_expenses_month_notes`; Phase 4's goals migration follows as `0008`. No migration that can run in the same batch as `0002` uses the `'wallet'` enum value; a migration never uses an enum value it adds; data steps follow Phase 2's migration pattern (after a `--> statement-breakpoint` at the end of the generated file). Anything that empties tables goes through `server/test/db-guard.ts`.
- CLAUDE.md's invariants hold: money in integer minor units, never floats; only `expense` rows count as spending, and only `income` rows count as income (transfers, crypto moves and corrections count as neither); `insertTransaction` is the only way to write a transaction; dates are `YYYY-MM-DD` and months `YYYY-MM` strings with UTC arithmetic; "today" comes from the injected `Clock` on the server (APP_TZ) and from Baku time on the web.
- Module rules (Phase 1): Expenses' API lives under `/api/expenses`, its tables in `server/src/modules/expenses/schema.ts`, its shared schemas and types in `shared/src/modules/expenses/`. Expenses reads Money only through `server/src/modules/money/public.ts` (this phase adds to it); Money's `schema.ts` may import Expenses' `schema.ts` for the payment foreign key. The contract tests pass unchanged.
- The Phase 2 toolkit is used exactly as named and not changed: `MonthSchedule`, `occurrenceIn`, `activeFromOnCreate`, `activeFromOnSwitchOn`, `isActiveIn`, `periodState`, `PeriodState`, `nextPeriod`, `previousPeriod`, `periodStart`, `periodEnd`, `ensurePeriod`, `dueCandidates`, `PeriodListStore`, `ListCandidate`, `EnsureMode`, `EnsureResult`, `activeFrom()`, `archivedAt()`, `droppedAt()`, `NoteBody`, `Markdown`, `NoteEditor`, `Switch`, `scheduleLabel`, `startsLabel`, `freshTestDatabase`, `migrateThrough`.
- Archiving: a nullable `archived_at timestamptz`; the API takes `{ archived: boolean }` in the PATCH; lists hide archived rows unless asked with `?all=1`; the web shows them in `web/src/components/ArchivedGroup.tsx` with a restore action.
- Home: tile ids, orders, sizes and data shapes stay as Phase 1 made them: bills `expenses-bills` 40, pace `expenses-pace` 60, spent `expenses-spent` 70. Order 50 is Phase 4's Goals tile.
- Copy: sentence case, the typographic apostrophe ’, no all-caps labels, one name per action through its flow (`Add bill` → `Bill added`; `Mark paid` → `Marked paid`; `Remove from December` → `Removed from December`), empty states that say what to do.
- Look and motion: Phase 1's tokens and shapes (bills `blush`, spending `mint`, white tiles `rounded-[26px] p-3.5`, pills `rounded-full`, `text-ink/72` secondary text, chart tones `teal`, `blush-deep`, `lilac-deep`, `butter-deep`, `mint-deep`, `slate`, `ink` in that order). Every amount has the `num` utility. Nothing animates on load; checks draw, rows animate in and out, sheets slide up, numbers roll on a currency switch, all off under `prefers-reduced-motion`. No grey drop shadows.
- Every task ends green: `npm run typecheck`, `npm test`, `npm run e2e` (chromium, chromium-reduced-motion, webkit), `npx tsx web/scripts/check-contrast.ts`, `npx tsx web/scripts/check-font.ts`, with nothing left listening on 4100, 4200 or 5273. Server tests need `npm run db:up`.

**Step conventions** (as in Phases 1 and 2): "Steps 2–4" means: run the task's new or changed tests and watch them fail for the stated reason; implement what the Interfaces block says; run them again and watch them pass. "Verify" is the full green line above. When an endpoint changes, its server tests, web callers, `mockApi` keys and e2e routes change in the same task. Server tests use `TEST_TODAY = '2026-12-08'` (a Tuesday); to move time, pass `clock: fixedClock(…)` to `testDeps` and call `clock.advance(ms)`. Seeded bills (`seedAll()`): Claude $100.00 and Spotify $7.50, USD, monthly on the 1st, in Subscriptions, no account.

## Decisions this plan settles

The design and the brief leave these open; every task follows them.

- **D1. Bills follow Checklist's rules** (Phase 2 D1–D3, D6) at month scale: a month's rows are stored copies; reading the current month stores its missing rows; a past month is never filled; a future month is a preview until acted on (paying, adding a one-off or removing a bill stores it first). Creating a bill sets `activeFrom = activeFromOnCreate('month', today)` and ensures the current month again, so it joins this month whatever its due day (a yearly bill only in its own month). Switching on, a schedule change on a switched-on bill, and restoring a switched-on bill move `activeFrom` to `max(activeFrom, activeFromOnSwitchOn('month', today))`: next month. Name, amount, currency, category and account changes move nothing. Every bill write first ensures the current month. Archiving keeps the switch; an archived bill answers 409 `bill_archived` to any patch but a restore.
- **D2. Schedule storage.** `bills` keeps its `cadence`, `due_day` and `due_month` columns with their checks; the code and the API speak `MonthSchedule`. The columns already hold exactly a `MonthSchedule` with database checks, so moving to `jsonb` would rewrite data for nothing.
- **D3. Payment link.** `transactions.month_bill_id` (unique, nullable, references `month_bills`) links a payment to its month row. Payments of a template bill also keep writing `bill_id` and `bill_month`, so "one expense per bill per month" stays enforced by Phase 1's `tx_bill_month` index and a bill's page reads its history by `bill_id`; a one-off's payment has `bill_id` null. The pay sheet, the default date (the due date, or today when that is still ahead) and the default amount (converted into the account's currency) stay as they are.
- **D4. Order and editing.** A month's rows are ordered by due date, then name, then id; there is no manual reordering (the design asks for none and this is today's order). Paying, unpaying, adding a one-off and removing work in any month, past ones included, so history can be corrected; only the automatic filling follows past/current/future. Removing a one-off deletes it; removing a bill's row sets `dropped_at`. A paid row can't be removed (409 `bill_paid`): unmark it first. A one-off's due date must fall in its month (400 `not_in_month`). Writing a note never stores a month's list.
- **D5. Migration.** For every month that has a bill payment, `0006` stores the list Phase 1's computed checklist showed (bills switched on and not archived that fall due that month, paid or not) plus any bill paid that month that has since been switched off, so a real payment never disappears. "Switched on" here means `active_from` is not null, whatever its month, because Phase 1's checklist ignored when a bill was created. A row's due date is that month's `due_day`, clamped to the month's last day. Every existing payment gets its row's `month_bill_id`. The current month's list comes from the first ensure after the upgrade (any read, or the boot-time `atStart`), because only the server knows APP_TZ's today. `0004` sets `active_from` to the first day of the `created_at` month for bills that were active, and null for paused ones.
- **D6. One month for both tabs.** `/expenses?tab=analytics&month=2026-11`: `month` is dropped when it is the current Baku month, and a missing or invalid one means the current month. The `PeriodSwitcher` sits under the tabs. Analytics on a future month makes no request and says `January 2027 hasn’t started yet.`; the API answers 400 `month_in_future` for one.
- **D7. Bills pages.** The bills template has its own pages, `/expenses/bills` and `/expenses/bills/:id`, reached from an `All bills` pill on the Monthly bills tab (as Checklist reaches Templates). The on/off switch lives on the bill's page; the sheet edits the rest.
- **D8. Charts are hand-drawn SVG**, no library. Phase 1 already draws the net worth line, the pace tile and the interim charts by hand; the seven charts are polylines, a stroke-dasharray donut, rounded bars, a CSS grid and a flex bar; a chart library would add 50–100 kB to a phone app and fight the palette, the tabular figures and the reduced-motion rule. Geometry lives in pure, tested functions. Every SVG is `aria-hidden`; a chart whose numbers are not all visible as text has a visually hidden `ChartTable`. Nothing in a chart animates; the big pace figure rolls on a currency switch through `RollingNumber`.
- **D9. Analytics figures.** `asOf` is today for the current month and the month's last day for a past one; spending counts `expense` rows dated in the month up to `asOf`, each converted into the display currency at its own date. Pace compares with the same day last month (`sameDayLastMonth`) for the current month and with the whole previous month for a past one; the month-end projection exists only for the current month. A category is over its limit when `limitState` says `over` in the limit's currency. The donut shows at most seven slices: over-limit categories always keep their own slice and the smallest others fold into `Other`. The costliest weekday is the one with the highest average per occurrence over the days up to `asOf` (days without spending count), ties going to the earlier weekday. Income against spending shows the three months before the current month (the mockup's choice: a month in progress would flatter the share kept), or the three months ending with a past month. Biggest this month lists the five largest expenses in the display currency (ties: later date, then id), titled by their note, else their category, else `Expense`, with the account's own amount added when its currency differs. Interim analytics' net worth chart is not one of the seven and goes; Home's net worth tile keeps its 30-day line and `/api/money/networth` stays.

## Review Focus

1. **A bill edited on a day its month's list already exists** (rent goes up from January, the due day moves, the bill is switched off and on, archived and restored) → this month's row, paid or not, keeps its amount and due date; next month's preview shows the change. Pinned in Task 2 (`keeps this month’s list when a bill changes the same day`).
2. **Paying early across the month boundary** (January's rent on Dec 28, then a bill switched on during December, then Jan 1) → January keeps rent paid exactly once and gains the new bill; the payment counts in December's spending, because it is dated Dec 28. Pinned in Task 2 (`pays a future month’s bill early…`) and Task 4 (`counts an early payment in the month it was paid`).
3. **Several ensures of the same month at once** (Home's bills and spent tiles, the Monthly bills tab and the 1st-of-month job in the same second) → one row per bill. Pinned in Task 2.
4. **A month with little or nothing in it** (the 1st of the month, no expenses, no income in some months, an empty previous month) → every figure is a number (no `NaN`, no `Infinity`), the projection on the 1st is 0, and each chart says what is missing. Pinned in Task 4 (server) and Tasks 7 and 8 (web).
5. **Long names and big amounts on a 390 px phone** (a 60-character bill name, a `1,234,567.89 ₼` expense) → rows, legends and list titles truncate, bar labels stay compact, nothing scrolls sideways. Pinned in Tasks 5, 6, 7 and 8 (component tests) and Task 9 (e2e `expectPhoneLayout`).

---

## File structure (end of phase 3)

```
shared/src/modules/expenses/                  schemas (BillCreate/Patch on MonthSchedule, BillsQuery, BillPay, OneOffBillCreate,
                                              AnalyticsQuery), types (BillView, BillDetailView, BillPaymentView, MonthBillView,
                                              MonthView, Analytics*)
server/src/modules/expenses/schema.ts         bills (+active_from, +archived_at, −active), month_bills, month_notes
server/src/modules/money/schema.ts            transactions + month_bill_id
server/src/modules/expenses/bills/            service (template rules), routes
server/src/modules/expenses/months/           lists (billsStore, ensureMonth), service, routes
server/src/modules/expenses/analytics/        points, charts (pure), service
server/src/modules/expenses/jobs.ts           EXPENSES_JOBS
server/drizzle/0004…0007
web/src/components/ChartTable.tsx
web/src/modules/expenses/                     useExpensesMonth, hooks, ExpensesPage, PayBillSheet, BillSheet, BillFields,
                                              month/{MonthBillsTab,MonthBillRow,OneOffBillSheet},
                                              bills/{BillsPage,BillPage},
                                              analytics/{AnalyticsTab,geometry,text,PaceLines,PaceChart,CategoryDonut,
                                              SixMonths,DayByDay,BillsSplit,IncomeChart,BiggestList,analyticsFixtures}
web/e2e/expenses.spec.ts
```

---

### Task 1: The bills template on the toolkit: schedules, the switch and archiving

**Files:**
- Modify: `server/src/modules/expenses/schema.ts`, `server/src/modules/expenses/bills/{service,routes}.ts`, `server/src/modules/expenses/seed.ts`, `server/src/modules/money/transactions/billPayments.ts`, `server/src/modules/money/public.ts`, `shared/src/modules/expenses/{schemas,types}.ts`, `shared/src/schemas.ts` (export `CurrencyCode` if it is still private); web: the bill sheet, bills list and bill hooks Phase 1 moved into `web/src/modules/expenses/` (`grep -rln "BillSheet\|BillsList\|useBills" web/src/modules/expenses`), the module's test fixtures, every web test that builds a `BillView`
- Create: `server/drizzle/0004_expenses_bill_switch.sql` and `server/drizzle/0005_expenses_drop_bill_active.sql` with their `meta/` snapshots and journal entries (generated), `server/test/expenses-helpers.ts`, `server/test/bills-migration.test.ts`
- Delete: `server/src/modules/expenses/bills/occurrence.ts`, `server/test/occurrence.test.ts` (Phase 2's `occurrenceIn` and its tests cover both)
- Test: `server/test/{bills,expenses-seed,constraints}.test.ts`, the web bill sheet and Expenses page tests

**Interfaces:**
- Consumes: Phase 2's `MonthSchedule`, `occurrenceIn`, `activeFromOnCreate`, `activeFromOnSwitchOn`, `isActiveIn`, `activeFrom()`, `archivedAt()`, `freshTestDatabase`, `migrateThrough`, `scheduleLabel`; Phase 1's `requireCategoryOfKind`, `requireOpenAccount`, `requireManualAccount`, `HttpError`.
- Shared, replacing Phase 1's `BillCreate`, `BillPatch`, `BillSchedule` and `BillView` (`BILL_CADENCES` stays for the column enum):

```ts
export const BillName = z.string().trim().min(1).max(60);
export const BillCreate = z.strictObject({
  name: BillName, amount: PositiveMoneyString, currency: CurrencyCode, categoryId: Uuid,
  accountId: Uuid.nullable().optional(), schedule: MonthSchedule,
});
export const BillPatch = z
  .strictObject({
    name: BillName, amount: PositiveMoneyString, currency: CurrencyCode, categoryId: Uuid,
    accountId: Uuid.nullable(), schedule: MonthSchedule, on: z.boolean(), archived: z.boolean(),
  })
  .partial();
export const BillsQuery = z.object({ all: z.literal('1').optional() });
export type BillView = {
  id: string; name: string; amountMinor: number; currency: Currency; categoryId: string; accountId: string | null;
  schedule: MonthSchedule;
  on: boolean; // activeFrom !== null
  activeFrom: string | null; // a month's first day; after today right after switching on
  archived: boolean;
};
/** A payment as stored: the expense's signed amount (negative), in its account's currency. Phase 1's
 * `ChecklistItem['paid']` and money's `BillPayment` become this type. */
export type BillPaymentView = { transactionId: string; accountId: string; amountMinor: number; currency: Currency; date: string };
export type BillDetailView = BillView & { payments: (BillPaymentView & { month: string })[] }; // newest month first
```
- Storage (D2): `bills` gains `activeFrom()` and `archivedAt()` and loses `active`. In `bills/service.ts`: `toMonthSchedule(row: Pick<BillRow, 'cadence' | 'dueDay' | 'dueMonth'>): MonthSchedule` and `scheduleColumns(schedule: MonthSchedule): Pick<typeof bills.$inferInsert, 'cadence' | 'dueDay' | 'dueMonth'>`.
- Service (`today` is `clock.today()`):

```ts
export function listBills(db: Db, all: boolean): Promise<BillView[]>; // on first, then off; each by name, then id
export function getBill(db: Db, id: string): Promise<BillDetailView>; // 404 not_found
export function createBill(db: Db, today: string, input: BillCreate): Promise<BillView>;
export function patchBill(db: Db, today: string, id: string, patch: BillPatch): Promise<BillView>;
```
  Rules (D1): create → `activeFrom = activeFromOnCreate('month', today)`. `on: false` → null; `on: true` on a bill that is off → `activeFromOnSwitchOn('month', today)`, on one already on → unchanged. A `schedule` change on a switched-on bill, and `archived: false` on one, → `max(activeFrom, activeFromOnSwitchOn('month', today))`. `archived: true` sets `archived_at = now()` and keeps `activeFrom`. An archived bill answers 409 `bill_archived` to a patch without `archived: false`. Phase 1's category and account checks stay.
- Until Task 2 replaces it, Phase 1's computed `checklistFor(db, month)` lists a bill when it is not archived, `isActiveIn(activeFrom, 'month', month)`, and `occurrenceIn(toMonthSchedule(bill), month)` is not null; `payBill`'s due check uses `occurrenceIn` too.
- Money's `public.ts` gains `billPaymentHistory(db: DbExecutor, billId: string): Promise<(BillPayment & { month: string })[]>`: rows with `bill_id = billId`, newest `bill_month` first.
- Routes: `GET /bills[?all=1]` → `BillView[]`; `POST /bills` → 201 `BillView`; `GET /bills/:id` → `BillDetailView`; `PATCH /bills/:id` → `BillView`. Unknown ids 404 `not_found`, malformed ids 400 `validation`.
- Seed: `seedDefaultBills` inserts Claude and Spotify on `{ kind: 'monthly', day: 1 }` with `activeFrom = activeFromOnCreate('month', deps.clock.today())`.
- Migrations: add the two columns and generate `0004_expenses_bill_switch` (two `ADD COLUMN`s, nothing dropped); append after a breakpoint `UPDATE "bills" SET "active_from" = date_trunc('month', "created_at")::date WHERE "active";`. Then remove `active` from the schema and generate `0005_expenses_drop_bill_active` (one `DROP COLUMN`). Two steps, because adding and dropping a column of one table in one generate makes drizzle-kit ask interactively whether it is a rename.
- `server/test/expenses-helpers.ts`: `categoryId(db: Db, name: string): Promise<string>`; `billBody(categoryId: string, overrides?: Partial<BillCreate>): BillCreate` (defaults `{ name: 'Rent', amount: '800.00', currency: 'AZN', categoryId, schedule: { kind: 'monthly', day: 1 } }`); `addBill(agent, body): Promise<BillView>`; `addAccount(agent, currency: Currency, name?: string): Promise<AccountView>`.
- Web, so today's screens keep working: the bill sheet builds `schedule` from its Repeats, Due day and Due month fields and shows `schedule.day` and `schedule.month` issues under those fields; its switch sends `on`; the bills list shows `scheduleLabel(bill.schedule)` and `Off` in place of `Paused`; `useBills()` asks `/api/expenses/bills`.

- [ ] **Step 1: Write failing tests.**
  - `bills.test.ts` (the create, list and patch cases move to the new shape):
    - `it('creates a bill that is on from this month, with its schedule')`: `billBody(await categoryId(db, 'Housing & utilities'))` → 201 `{ name: 'Rent', amountMinor: 80000, currency: 'AZN', schedule: { kind: 'monthly', day: 1 }, on: true, activeFrom: '2026-12-01', archived: false }`.
    - `it('accepts a yearly schedule and refuses a bad one')`: `{ kind: 'yearly', month: 3, day: 15 }` → 201; `{ kind: 'monthly', day: 32 }`, `{ kind: 'yearly', day: 1 }`, the old `cadence`/`dueDay` keys, an unknown key → 400 `validation`.
    - `it('switches off to activeFrom null and on again from next month, keeping the start when already on')`: off → `{ on: false, activeFrom: null }`; on → `'2027-01-01'`; on again → unchanged; with the clock on `2026-11-30`, on → `'2026-12-01'`.
    - `it('moves the start to next month when the schedule changes, not when the name, amount or account does')`.
    - `it('archives keeping the switch, hides it unless all=1, and restores a bill that was on from next month at the earliest')`.
    - `it('refuses changes to an archived bill except restoring it')`: PATCH `{ name }` → 409 `bill_archived`; `{ archived: false, name: 'Rent 2' }` → 200.
    - `it('lists bills that are on first, then those that are off, each by name')`.
    - `it('shows a bill with every month it was paid, newest first')`: pay Claude for `2026-11` and `2026-12` → `payments.map((p) => p.month)` is `['2026-12', '2026-11']`, each with its account and amount.
    - `it('answers 404 for an unknown bill and 400 for a malformed id')`.
    - The checklist case 'leaves out inactive bills' becomes `it('leaves out bills that are off, archived or not started yet')`: a bill switched on today is in January's checklist, not December's.
  - `expenses-seed.test.ts`: `it('adds Claude and Spotify switched on from this month')`.
  - `constraints.test.ts`: the bills due-date cases keep passing.
  - `bills-migration.test.ts`, on `freshTestDatabase('board_test_migration')`: `migrateThrough(db, '0003_checklist_templates')`; raw SQL inserts an active bill created `2026-11-20T10:00:00Z` and a paused one; `runMigrations(db)`. `it('starts an active bill from the month it was created and leaves a paused one off')` (`active_from` `'2026-11-01'` and null, `archived_at` null); `it('drops the active column')` (`information_schema.columns`). Close the pool in `afterAll`.
  - Web: the bill sheet test `it('adds a yearly bill with its schedule')` posts `schedule: { kind: 'yearly', month: 3, day: 15 }`; the bills list shows `Monthly on the 1st` and `Off`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: Generate the migrations** as described; read both files: `0004` has two `ADD COLUMN`s and the `UPDATE`, `0005` one `DROP COLUMN`; neither touches an enum.
- [ ] **Step 6: Verify and commit** `Make bills a template on the list toolkit, with a monthly or yearly schedule, an on/off switch that starts next month and archiving, and show each bill with the months it was paid`

---

### Task 2: Stored month lists: ensure, previews, paying through a month's row, and the monthly job

**Files:**
- Create: `server/src/modules/expenses/months/{lists,service,routes}.ts`, `server/src/modules/expenses/jobs.ts`, `server/drizzle/0006_expenses_month_lists.sql` with its `meta/` snapshot and journal entry, `server/test/{month-lists,month-pay,expenses-jobs,month-lists-migration}.test.ts`
- Modify: `server/src/modules/expenses/{schema,index,routes,public,tiles}.ts`, `server/src/modules/expenses/bills/{service,routes}.ts`, `server/src/modules/money/schema.ts`, `server/src/modules/money/transactions/{service,reads,billPayments}.ts`, `server/src/modules/money/public.ts`, `shared/src/modules/expenses/{schemas,types}.ts`, `server/test/expenses-helpers.ts`; web: `web/src/modules/expenses/hooks.ts`, the bills checklist and `PayBillSheet` (`grep -rln "useChecklist\|PayBillSheet" web/src/modules/expenses`), `web/src/lib/queries.ts`, the module's test fixtures and every web test that routes `/api/expenses/bills/checklist` or `/pay`
- Delete: Phase 1's `checklistFor`, `payBill`, `unpayBill`, `ChecklistItem`, `ChecklistQuery`, `queryKeys.checklist`; money's `billPayments` and `deleteBillPayment`
- Test: `server/test/{bills,home,money-public,constraints}.test.ts`, the web bills checklist and pay sheet tests

**Interfaces:**
- Consumes: Task 1's bills service and `toMonthSchedule`; Phase 2's `ensurePeriod`, `PeriodListStore`, `ListCandidate`, `EnsureMode`, `EnsureResult`, `occurrenceIn`, `periodState`, `droppedAt()`; Phase 1's `insertTransaction`, `loadRateBook`, `isUniqueViolation`, `JobSpec`.
- Table `monthBills` (`month_bills`) in Expenses' schema: `id` uuid pk random; `month` text not null; `billId` (`bill_id`) uuid null → `bills.id` (null for a one-off); `name` text not null; `amountMinor` bigint (`mode: 'number'`) not null; `currency` text not null; `categoryId` uuid not null → `categories.id`; `accountId` uuid null → `accounts.id`; `dueDate` date (`mode: 'string'`) not null; `droppedAt()`; `createdAt()`. Unique index `month_bills_bill_month` on `(bill_id, month)`; index `month_bills_month` on `month`. Checks: `month_bills_due_in_month` (`to_char(due_date, 'YYYY-MM') = month`), `month_bills_amount_positive` (`amount_minor > 0`), `month_bills_dropped_from_bill` (`dropped_at is null or bill_id is not null`).
- Money's `transactions` gains `monthBillId` (`month_bill_id`) uuid null → `month_bills.id` (no cascade) with unique index `tx_month_bill`.
- `0006_expenses_month_lists`: generate, then append after a breakpoint the D5 data step: for each month in `SELECT DISTINCT bill_month FROM transactions WHERE bill_id IS NOT NULL`, insert a row per bill that (is switched on, not archived and due that month: monthly, or yearly with `due_month` equal to the month's number) or has a payment that month, copying name, amount, currency, category and account, `due_date = make_date(year, month, least(due_day, <days in month>))`; then set `transactions.month_bill_id` from `(bill_id, bill_month)`.
- Shared:

```ts
export const BillPay = z.strictObject({ accountId: Uuid, amount: PositiveMoneyString.optional(), date: IsoDate.optional() });
export type MonthBillView = {
  id: string; // the stored row's id, or `preview:<billId>`
  billId: string | null; // null for a one-off
  name: string; amountMinor: number; currency: Currency; categoryId: string; accountId: string | null;
  dueDate: string;
  paid: BillPaymentView | null;
  preview: boolean;
};
export type MonthView = { month: string; state: PeriodState; bills: MonthBillView[] }; // Task 3 adds note
```
- `months/lists.ts` (the toolkit's month user, mirroring Checklist's `lists.ts`):

```ts
/** templateItemId is the bill id; activeFrom the bill's. */
export type BillCandidate = ListCandidate & {
  name: string; amountMinor: number; currency: Currency; categoryId: string; accountId: string | null;
};
/** kind 'month'. candidates: bills not archived, by name then id, with toMonthSchedule. insertMissing copies the
 * fields with dueDate = occurrenceIn(schedule, month), ON CONFLICT (bill_id, month) DO NOTHING. */
export function billsStore(db: DbExecutor): PeriodListStore<BillCandidate>;
export function ensureMonth(db: DbExecutor, month: string, today: string, mode: EnsureMode): Promise<EnsureResult<BillCandidate>>;
```
- `months/service.ts`:

```ts
/** ensureMonth(read); the rows not dropped with their payments; for a future month, then a preview per due candidate
 * with no row (dropped ones included); all ordered by dueDate, name, id (D4). */
export function monthFor(db: DbExecutor, month: string, today: string): Promise<MonthView>;
export type MonthBillRow = typeof monthBills.$inferSelect;
/** ensureMonth(act), then the month's row for the bill that isn't dropped; 404 not_found when there is none. */
export function storedBillRow(db: DbExecutor, month: string, today: string, billId: string): Promise<MonthBillRow>;
/** 404 not_found for a missing or dropped row. The expense: the row's category, note = the row's name, date
 * body.date ?? (dueDate < today ? dueDate : today), amount body.amount ?? the row's amount converted into the account's
 * currency on that date, original amount and currency kept when they differ, billId and billMonth = the row's bill and
 * month, monthBillId = the row. A unique violation is 409 already_paid. */
export function payMonthBill(db: Db, id: string, body: BillPay, today: string): Promise<MonthBillView>;
/** 404 not_paid when the row has no payment. */
export function unpayMonthBill(db: Db, id: string): Promise<void>;
```
- Routes (`monthsRouter(deps)`, mounted by `expensesRouter`): `GET /months/:month` → `MonthView`; `POST /month-bills/:id/pay` → 201 `MonthBillView`; `DELETE /month-bills/:id/pay` → 204; `POST /months/:month/bills/:billId/pay` → 201 `MonthBillView` (`storedBillRow`, then `payMonthBill`). `:month` is checked with `Month` (400 `validation`). `GET /bills/checklist` and `POST|DELETE /bills/:id/pay` are gone (404 `not_found`).
- Bill writes (D1): `createBill` and `patchBill` first run `ensureMonth(db, monthOf(today), today, 'read')`; `createBill` runs it again after the insert.
- `jobs.ts`: `EXPENSES_JOBS: readonly JobSpec[] = [{ name: 'ensure this month', cron: '5 0 1 * *', run, atStart }]`, both `ensureMonth(deps.db, monthOf(today), today, 'read')` with `today = deps.clock.today()`; `expensesModule` gains `jobs: EXPENSES_JOBS`.
- Money's `public.ts`: `NewTransaction` gains `monthBillId?: string | null`; `ExpenseRow` gains `monthBillId: string | null`; `monthBillPayments(db: DbExecutor, monthBillIds: readonly string[]): Promise<Map<string, BillPayment>>` and `deleteMonthBillPayment(db: DbExecutor, monthBillId: string): Promise<boolean>` replace `billPayments` and `deleteBillPayment`.
- Expenses' `public.ts`: `monthFor` replaces `checklistFor`.
- Tiles: the bills provider reads `monthFor` for this month and next: `paid` and `total` over this month's rows, `dueMinor` = Σ unpaid this month in the display currency at today's rate, `next` = the earliest unpaid row this month (overdue ones included), else the earliest unpaid row or preview of next month, else null. The spent provider's unpaid bills come from this month's unpaid rows.
- `server/test/expenses-helpers.ts` gains `monthOn(agent, month): Promise<MonthView>`, `storedRows(db, month)` (raw `month_bills` rows of the month, dropped ones included) and `payRow(agent, row: MonthBillView, month: string, accountId: string)` (the preview route for a preview).
- Web: `expensesKeys = { bills: (all: boolean) => ['bills', all ? 'all' : 'active'] as const, bill: (id: string) => ['bill', id] as const, month: (month: string) => ['bills-month', month] as const }` in the module's `hooks.ts`. `useMonth(month)` → `GET /api/expenses/months/<month>`, no placeholder data. `usePayBill(month)` takes `{ bill: MonthBillView; accountId: string; amount?: string }` and posts to `/api/expenses/months/<month>/bills/<billId>/pay` for a preview, else `/api/expenses/month-bills/<id>/pay`; a stored row is replaced in the cache from the answer, a preview reloads the month. `useUnpayBill(month)` takes the row id → `DELETE /api/expenses/month-bills/<id>/pay`, unticked at once and restored on failure. Both settle with `invalidateMoney` and the month key. `invalidateMoney` also reloads `['bills-month']` and `['bill']`. The bills checklist reads `useMonth(month).data.bills`; `PayBillSheet` takes `bill: MonthBillView | null`.

- [ ] **Step 1: Write failing tests.**
  - `month-lists.test.ts`:
    - `it('stores this month’s list on the first read, once')`: two GETs of `/api/expenses/months/2026-12` → Claude and Spotify, the same ids, `dueDate: '2026-12-01'`, `preview: false`, `state: 'current'`; two stored rows.
    - `it('previews a future month without storing it')`: `2027-01` → both, ids `preview:<billId>`, `state: 'future'`; no stored rows.
    - `it('never fills a past month')`: `2026-11` → `{ state: 'past', bills: [] }`; no stored rows.
    - `it('puts a yearly bill in its own month only, and day 31 on a short month’s last day')`: yearly `{ month: 2, day: 29 }` previews in `2027-02` due `2027-02-28` and not in `2027-03`; monthly 31 is due `2027-02-28`.
    - `it('joins a new bill to this month whatever its due day')`: a monthly bill on the 1st created on Dec 8 is in December due `2026-12-01`; a yearly March bill isn't, and previews in `2027-03`.
    - `it('keeps this month’s list when a bill changes the same day')` (Review Focus 1): after reading December, Claude's amount goes to `120.00` and its schedule to day 15, Spotify is switched off, on again, archived and restored → December is unchanged (ids, `amountMinor` 10000, due `2026-12-01`, a paid Claude stays paid); January previews Claude at 12000 due `2027-01-15` and Spotify.
    - `it('starts a bill switched on today from next month')`: a bill created on Nov 30 and switched off the same day, clock advanced to Dec 8, switched on → `activeFrom: '2027-01-01'`; December has no row for it; January previews it.
    - `it('stores each bill once when ensures run together')` (Review Focus 3): `Promise.all` of three GETs of December, `GET /api/home?currency=USD` and the job's `run` → two stored rows.
    - `it('leaves out archived bills')`.
    - `it('answers 400 for a month that is not one')`: `/months/2026-13`, `/months/2026-1`.
  - `month-pay.test.ts` (Phase 1's pay and unpay cases move here, through the row routes, with the same values):
    - `it('pays a row and records the payment against the row, the bill and the month')`: the expense has `month_bill_id`, `bill_id`, `bill_month: '2026-12'`, `note: 'Claude'`.
    - `it('pays a future month’s bill early, storing that month')` (Review Focus 2): on Dec 8, `POST /months/2027-01/bills/<Claude>/pay` → 201 `{ preview: false, paid: { date: '2026-12-08' } }`; January has two stored rows; a bill switched on in December (`activeFrom` `2027-01-01`), then the clock on `2027-01-01` → January gains it, Claude still paid once, three rows.
    - `it('pays a past month’s row')`: December read on Dec 8, clock on `2027-01-05`, December's Spotify paid → dated `2026-12-01`.
    - `it('answers 404 for a bill not due that month, an archived bill’s preview and an unknown bill')`.
    - `it('answers 409 already_paid and creates exactly one expense when two payments race')`.
    - `it('shows the row unpaid again once its expense is deleted through the transactions API')`.
    - `it('unpays a row, and answers 404 not_paid when it was not paid')`.
    - `it('no longer answers /bills/checklist or /bills/:id/pay')`.
  - `expenses-jobs.test.ts`: `it('registers ensure this month at 00:05 on the 1st in the time zone')` (`'5 0 1 * *'`, `{ timezone: 'Asia/Baku' }`); `it('stores the new month’s list when it runs and at start, once')` (clock on `2027-01-01`, `run` then `atStart` → two rows for `2027-01`).
  - `month-lists-migration.test.ts` (D5): `migrateThrough(db, '0005_expenses_drop_bill_active')`; raw SQL: categories, a USD account, bills A (on, monthly 31), B (on, yearly Nov 15), C (off, monthly 5), D (on, monthly 10, archived); payments of A for `2026-10` and `2026-11`, of C for `2026-11`, and one expense with no bill; `runMigrations(db)`:
    - `it('stores a list for every month with a paid bill, as the checklist showed it, plus paid bills now off')`: `2026-10` → A due `2026-10-31`, paid; `2026-11` → C due `2026-11-05` paid, B due `2026-11-15` unpaid, A due `2026-11-30` paid; no rows for other months; D nowhere.
    - `it('links every bill payment to its month’s row and leaves other expenses alone')`.
    - `it('fills the current month on its first read')`: `monthFor(db, '2026-12', '2026-12-08')` → A only, stored.
  - `constraints.test.ts`: `describe('month bill constraints')`: a due date outside its month and a zero amount → 23514; a dropped one-off → 23514; a second row for the same bill and month → 23505; a second payment for one row → 23505 (`tx_month_bill`).
  - `money-public.test.ts`: `monthBillPayments` maps each paid row to its payment; `deleteMonthBillPayment` is true, then false, and leaves other rows' payments.
  - `home.test.ts`: Phase 1's bills tile cases (one paid, one overdue, one due later; all paid with `next` from January; no bills) read the stored list; `it('counts a row paid for this month even after its bill is switched off')`.
  - Web: the bills checklist and pay sheet tests use `MonthView` fixtures (`monthBill(overrides)` and `monthView(overrides)` builders in the module's fixtures) and the row routes; `it('pays a preview bill through its bill and month and reloads the month')` tests `usePayBill` with a preview row.
- [ ] **Steps 2–4.**
- [ ] **Step 5: Generate the migration** with `npm run db:generate -w server -- --name=expenses_month_lists` and append the data step. Read it: one `CREATE TABLE`, one `ADD COLUMN` on `transactions`, the foreign keys, indexes and checks, then the `INSERT … SELECT` and the `UPDATE`; no `'wallet'`, no enum.
- [ ] **Step 6: Verify and commit** `Store each month’s bills as a list filled from the switched-on bills, preview future months until a bill is paid early, link every payment to its month’s row, and keep the current month filled by a job on the 1st and on every read`

---

### Task 3: One-off bills, dropping a bill from a month, and month notes

**Files:**
- Create: `server/drizzle/0007_expenses_month_notes.sql` with its `meta/` snapshot and journal entry, `server/test/month-edits.test.ts`
- Modify: `server/src/modules/expenses/schema.ts`, `server/src/modules/expenses/months/{service,routes}.ts`, `shared/src/modules/expenses/{schemas,types}.ts`, `server/test/home.test.ts`, the web expenses fixtures (`monthView` gains `note: ''`)

**Interfaces:**
- Consumes: Task 2's `ensureMonth`, `storedBillRow`, `monthFor`; Phase 2's `NoteBody`.
- Table `monthNotes` (`month_notes`): `month` text pk, `body` text not null, `updated_at` timestamptz not null default now().
- Shared: `OneOffBillCreate = z.strictObject({ name: BillName, amount: PositiveMoneyString, currency: CurrencyCode, categoryId: Uuid, accountId: Uuid.nullable().optional(), dueDate: IsoDate })`; `MonthView` gains `note: string` (`''` when none).
- Service:

```ts
/** 400 not_in_month unless monthOf(dueDate) === month; Phase 1's category and account checks; ensureMonth(act) first. */
export function addOneOffBill(db: Db, month: string, today: string, body: OneOffBillCreate): Promise<MonthBillView>;
/** 404 not_found for a missing or dropped row; 409 bill_paid for a paid one; a one-off is deleted, a bill's row dropped. */
export function removeMonthBill(db: Db, id: string): Promise<void>;
/** An empty body deletes the note; otherwise insert or update. Never touches the month's list. */
export function saveMonthNote(db: Db, month: string, body: string): Promise<void>;
```
- Routes: `POST /months/:month/bills` → 201 `MonthBillView`; `DELETE /month-bills/:id` → 204; `DELETE /months/:month/bills/:billId` → 204 (`storedBillRow`, then `removeMonthBill`); `PUT /months/:month/note` (`NoteBody`) → 204. Paying or unpaying a dropped row answers 404 `not_found`.

- [ ] **Step 1: Write failing tests** in `month-edits.test.ts`:
  - `it('adds a one-off bill to one month only')`: `{ name: 'Plumber', amount: '60.00', currency: 'AZN', categoryId, dueDate: '2026-12-20' }` to December → 201 `{ billId: null, preview: false, dueDate: '2026-12-20' }`; December lists it between the bills by due date; January and `GET /bills` don't.
  - `it('stores a future month before adding a one-off to it')`: January → Claude, Spotify and the one-off, none a preview.
  - `it('refuses a one-off due outside its month, a bad body and an income category')` → 400 `not_in_month`, 400 `validation`, 400 `category_kind_mismatch`.
  - `it('pays and unpays a one-off')`: the expense has `bill_id` null, `bill_month: '2026-12'` and the row's `month_bill_id`.
  - `it('drops a bill from one month so it never comes back')`: `DELETE /month-bills/<Claude in December>` → 204; two GETs and the job → no Claude in December; the row has `dropped_at`; January still previews Claude; pay, unpay and delete on it → 404.
  - `it('drops a bill from a future month through its bill, storing the month')`: `DELETE /months/2027-01/bills/<Spotify>` → 204; January has Claude stored and no Spotify.
  - `it('deletes a one-off outright')`; `it('refuses to remove a paid bill: 409 bill_paid')`.
  - `it('saves, replaces and clears a month’s note, without storing a future month’s list')`: PUT `'**Rent** goes up in January'` to December → its `note`; PUT `''` → `note: ''` and no `month_notes` row; a note on `2027-02` → no `month_bills` rows for it.
  - `it('answers 400 for a month that is not one on every month path')`.
  - `home.test.ts`: `it('leaves a dropped bill out of the bills tile and counts a one-off')`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: Generate the migration** (`--name=expenses_month_notes`): one `CREATE TABLE`.
- [ ] **Step 6: Verify and commit** `Let a month take a one-off bill or drop a bill without touching the bills, refuse to remove a paid one, and give each month a markdown note`

---

### Task 4: The Analytics API, shared with the pace and spent tiles

**Files:**
- Create: `server/src/modules/expenses/analytics/{points,charts,service}.ts`, `server/test/{analytics-charts,analytics}.test.ts`
- Modify: `server/src/modules/money/transactions/reads.ts`, `server/src/modules/money/public.ts`, `server/src/modules/expenses/{routes,tiles}.ts`, `shared/src/modules/expenses/{schemas,types}.ts`, `server/test/{home,money-public}.test.ts`

**Interfaces:**
- Consumes: Phase 1's `spendingPace`, `computeLimits`, `sameDayLastMonth`, `expensesBetween`, `listCategoryViews`, `loadRateBook`, `RateBook`, `limitState`, `roundHalfAwayFromZero`; Phase 2's periods and `isoWeekday`; Task 2's `ExpenseRow.monthBillId`.
- Money's `public.ts` gains `type IncomeRow = { id: string; accountId: string; categoryId: string | null; amountMinor: number; currency: Currency; date: string }` (positive, the account's currency) with `incomeBetween(db: DbExecutor, from: string, to: string): Promise<IncomeRow[]>` (`kind = 'income'` only, both ends inclusive), and `accountNames(db: DbExecutor): Promise<Map<string, string>>` (every account, archived ones included).
- Shared:

```ts
export const AnalyticsQuery = z.object({ month: Month, currency: DisplayCurrencyCode });
export type AnalyticsPace = {
  spentMinor: number;
  thisMonth: number[]; // running totals, one per day through asOf
  lastMonth: number[]; // running totals, one per day of the month before
  comparedTo: string; // sameDayLastMonth(asOf), or the previous month's last day for a past month
  lastMonthToDateMinor: number;
  projectedMinor: number | null; // current month only
};
export type AnalyticsCategory = { categoryId: string | null; name: string; spentMinor: number; over: boolean };
export type AnalyticsMonth = { month: string; spentMinor: number };
export type AnalyticsCalendar = { days: number[]; costliest: { weekday: Weekday; averageMinor: number } | null };
export type AnalyticsIncomeMonth = { month: string; incomeMinor: number; spentMinor: number };
export type AnalyticsExpense = {
  transactionId: string; title: string; categoryName: string | null; date: string; accountName: string;
  amountMinor: number; // display currency
  nativeMinor: number; nativeCurrency: Currency; // the account's own amount
};
export type AnalyticsView = {
  month: string; currency: DisplayCurrency; state: 'past' | 'current'; asOf: string;
  pace: AnalyticsPace;
  categories: AnalyticsCategory[]; // largest first, zero left out
  months: AnalyticsMonth[]; // six, oldest first, ending with month
  calendar: AnalyticsCalendar; // days[i] = day i + 1, through asOf
  bills: { billsMinor: number; otherMinor: number };
  income: AnalyticsIncomeMonth[]; // three, oldest first
  biggest: AnalyticsExpense[]; // up to five
};
```
- `analytics/points.ts`: `type SpendPoint = ExpenseRow & { minor: number }` (the display currency at the row's date); `toSpendPoints(rows: readonly ExpenseRow[], rates: RateBook, currency: DisplayCurrency): SpendPoint[]`.
- `analytics/charts.ts`, pure (D9). The service passes each function the points it needs: `inMonth` are the month's points up to `asOf`.

```ts
export function paceChart(points: readonly SpendPoint[], month: string, asOf: string, state: 'past' | 'current'): AnalyticsPace; // wraps spendingPace(points, asOf)
export function categoryChart(inMonth: readonly SpendPoint[], categories: readonly CategoryView[], rates: RateBook, asOf: string): AnalyticsCategory[]; // over from computeLimits with no unpaid bills; null category → 'Uncategorized'
export function monthsChart(points: readonly SpendPoint[], months: readonly string[]): AnalyticsMonth[];
export function calendarChart(inMonth: readonly SpendPoint[], month: string, asOf: string): AnalyticsCalendar;
export function billsSplit(inMonth: readonly SpendPoint[]): { billsMinor: number; otherMinor: number }; // bills: monthBillId !== null
export function incomeChart(points: readonly SpendPoint[], income: readonly { date: string; minor: number }[], months: readonly string[]): AnalyticsIncomeMonth[];
export function biggestExpenses(inMonth: readonly SpendPoint[], categoryNames: ReadonlyMap<string, string>, accountNames: ReadonlyMap<string, string>, count?: number): AnalyticsExpense[]; // count 5
```
- `analytics/service.ts`: `analyticsFor(db: Db, month: string, today: string, currency: DisplayCurrency): Promise<AnalyticsView>`: 400 `month_in_future` when `month > monthOf(today)`; one `expensesBetween` from the first of the six months to `asOf`, one `incomeBetween` over the income months, then the chart functions. A missing rate surfaces as Phase 1's 503 `rates_missing`.
- Route: `GET /analytics?month=&currency=` (`AnalyticsQuery`) → `AnalyticsView`.
- Tiles share it: the pace provider is `paceChart` over last and this month for `today` (`PaceTile = { month, spentMinor, projectedMinor, thisMonth, lastMonth }`, its shape unchanged); the spent provider takes `totalMinor`, `comparedTo` and `lastMonthToDateMinor` from the same `paceChart` and keeps its limits as Phase 1 computes them.

- [ ] **Step 1: Write failing tests.**
  - `analytics-charts.test.ts` (hand-built USD points; a rate book with 1.7 AZN per USD):
    - `it('paces the current month with a projection and the same day last month')`: points on Dec 1, 3 and 8 and on Nov 2 and 8, `asOf` `2026-12-08` → `thisMonth` has 8 entries, `projectedMinor = roundHalfAwayFromZero(spent × 31 / 8)`, `comparedTo: '2026-11-08'`, `lastMonthToDateMinor` = November through the 8th.
    - `it('paces a past month in full with no projection, against the whole month before')`: November, `asOf` `2026-11-30` → 30 entries, `projectedMinor: null`, `comparedTo: '2026-10-31'`.
    - `it('gives zeros, not NaN, on the 1st of a month with nothing spent')` (Review Focus 4): `asOf` `2027-01-01`, no points → `{ spentMinor: 0, projectedMinor: 0, thisMonth: [0] }`; `comparedTo` for `2026-03-31` is `2026-02-28`.
    - `it('ranks categories by spend, names a missing category Uncategorized and flags one over its limit in the limit’s currency')`: $60.00 in a category limited to 100 ₼ → `over: true` (102 ₼), $50.00 in it → `over: false`; zero categories left out.
    - `it('totals each of six months, empty ones at zero')`.
    - `it('totals each day through asOf and finds the costliest weekday on average')`: December through Dec 8: Tuesdays Dec 1 $20 and Dec 8 $60, Thursday Dec 3 $35 → `costliest: { weekday: 2, averageMinor: 4000 }` (averages rounded half away from zero); a tie goes to the earlier weekday; no spending → `costliest: null`.
    - `it('splits bill payments from everything else')`.
    - `it('pairs income with spending per month')`.
    - `it('lists the five largest expenses in the display currency with their own amount, titled by note, then category')`: ties go to the later date, then the smaller id; an empty note takes the category name, no category `Expense`.
  - `analytics.test.ts` (rates seeded as `home.test.ts` does; a USD and an AZN account):
    - `it('answers every chart for the month in the display currency')`: Dec 2 Groceries $40.00 (USD), Dec 4 `Headphones` 340.00 ₼ in Shopping, Claude paid Dec 1 from USD → USD: `pace.spentMinor: 34000`; categories `['Shopping', 'Subscriptions', 'Groceries']`; `bills: { billsMinor: 10000, otherMinor: 24000 }`; `biggest[0]` `{ title: 'Headphones', amountMinor: 20000, nativeMinor: 34000, nativeCurrency: 'AZN' }`; in AZN the same figures × 1.7.
    - `it('counts only expense rows')`: an income, a transfer, a correction and a crypto move in December change no spending figure; only the income shows under `income`.
    - `it('uses the three months before this one for income, and the three ending with a past month')`.
    - `it('counts an early payment in the month it was paid')` (Review Focus 2): January's Claude paid on Dec 8 counts in December's `bills.billsMinor`.
    - `it('gives zeros and empty lists for a month with nothing in it')` (Review Focus 4).
    - `it('answers 400 month_in_future after this month, 400 for a bad month or currency, 503 rates_missing in AZN before any rate, and 401 without a session')`.
  - `money-public.test.ts`: `it('incomeBetween returns only income rows, positive, both ends inclusive')`; `it('accountNames names every account, archived ones too')`.
  - `home.test.ts`: `it('gives the pace and spent tiles the same figures as Analytics for this month')`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: Verify and commit** `Serve all seven analytics charts for any month in USD or AZN from one call, built from pure chart functions that the pace and spent tiles on Home now share`

---

### Task 5: The bills pages: list, add, edit, switch, archive and payment history

**Files:**
- Create: `web/src/modules/expenses/bills/{BillsPage,BillPage}.tsx` and their tests, `web/src/modules/expenses/BillFields.tsx`
- Modify: `web/src/modules/expenses/index.tsx` (routes), the bill sheet (`BillSheet.tsx`), `web/src/modules/expenses/hooks.ts`, the Monthly bills tab (it loses the bills list and gains an `All bills` link), `web/src/modules/expenses/ExpensesPage.test.tsx`, `web/e2e/board.spec.ts` (Phase 1's "open a bill on Expenses")
- Delete: the bills list component (`grep -rln "export function BillsList" web/src/modules/expenses`) and its tests (their cases move to `BillsPage.test.tsx`)

**Interfaces:**
- Consumes: Task 1's API and views; Phase 2's `Switch`, `scheduleLabel`, `startsLabel`; Phase 1's `TileFrame`, `BottomSheet`, `ArchivedGroup`, `SubmitButton`, `SaveAlert`, `PRIMARY_BUTTON_CLASS`, `SECONDARY_BUTTON_CLASS`, `useFormErrors`, `useToast`, `useToday`, `formatDay`, `formatMonthYear`, `LoadError`, `SkeletonRows`, money's `useAccounts`, `useCategories`.
- Hooks: `useBills(all = false)` (`expensesKeys.bills(all)`), `useBill(id)` (`expensesKeys.bill(id)`, `GET /api/expenses/bills/<id>`), `useCreateBill()`, `usePatchBill(id)`. Every bill write invalidates `['bills']`, `['bill', id]`, `['bills-month']` and `['home']` (a new bill joins this month).
- `BillFields`: the Name, Amount, Currency, Category and Default account fields, moved out of the bill sheet so the one-off sheet (Task 6) shares them.
- Routes in the expenses `WebModule`: `/expenses/bills` → `BillsPage`, `/expenses/bills/:id` → `BillPage`.
- BillsPage: back link `Expenses`; h1 `Bills`; `Add bill` (primary pill) opens the sheet; a blush tile listing the bills, each a link to its page with the name (truncated), `scheduleLabel` and the amount (`num`), tagged `Off` or with `startsLabel`; empty `No bills yet. Add the ones you pay every month.`; `ArchivedGroup` of archived bills, each with `Restore` (`aria-label` `Restore <name>`) → PATCH `{ archived: false }`, toast `Bill restored`.
- Bill sheet: create mode titled `Add bill`, submit `Add bill` / `Adding bill…`, toast `Bill added`; edit mode titled `Edit bill`, submit `Save` / `Saving…`, toast `Bill saved`; fields `BillFields`, then Repeats (Monthly, Yearly), Due day, Due month for yearly. No switch in the sheet any more.
- BillPage (`BillDetailView`): back link `Bills`; h1 the name; a blush tile with the amount (26 px / 800), the schedule label, the category and `Paid from <account>` or `No default account`; `Edit` pill (the sheet in edit mode); `Switch` labelled `Fills monthly bills` with the hint `Joins each month it’s due in.` (on and started), `startsLabel` with a full stop (on, not started), or `Switch on to start next month.` (off); toasts `Bill switched on. Starts Jan 1.` (with `startsLabel`) and `Bill switched off.`. A white tile titled `Paid` lists `payments`: `December 2026`, `Dec 1 from Kapital USD` and the amount (without its sign); empty `Not paid in any month yet.`. Last, `Archive bill` (secondary pill) → toast `Bill archived`, back to Bills. An archived bill shows `This bill is archived.`, no Edit and no switch, and `Restore bill` (primary). A 404 shows `Bill not found.` with a link `Bills`; other errors `LoadError` `Couldn’t load this bill.`.
- Monthly bills tab: under the month's list, an `All bills` pill link to `/expenses/bills`.

- [ ] **Step 1: Write failing tests.**
  - `BillsPage.test.tsx`: `it('lists bills with their schedule, amount and state')` (`Rent` `Monthly on the 1st` `800.00 ₼`; `Domain` `Yearly on Mar 15` `Off`; `Gym` `Starts Jan 1`); `it('says what to do when there are no bills')`; `it('adds a bill with its schedule')` (POST body `{ name: 'Rent', amount: '800.00', currency: 'AZN', categoryId, accountId: null, schedule: { kind: 'monthly', day: 1 } }`, toast `Bill added`); `it('shows the server’s message under Due day')`; `it('restores an archived bill from Archived')`; `it('truncates a 60-character name')` (Review Focus 5).
  - `BillPage.test.tsx`: `it('shows the bill’s details and every month it was paid, newest first')`; `it('switches off and on, saying when it starts')`; `it('edits the bill in Edit bill')`; `it('archives the bill and goes back to Bills')`; `it('shows an archived bill read-only with Restore bill')`; `it('says Bill not found. for an unknown bill')`.
  - `ExpensesPage.test.tsx`: `it('links to All bills from Monthly bills')`; the moved bill cases go.
- [ ] **Steps 2–4.**
- [ ] **Step 5: e2e.** `board.spec.ts` "open a bill on Expenses" goes through `All bills` → `Claude` → `Edit`; the screenshot keeps its name.
- [ ] **Step 6: Verify and commit** `Give bills their own pages, where each can be added, edited, switched on and off, archived and restored, and shows every month it was paid`

---

### Task 6: The Monthly bills tab: month switcher, previews, one-off bills, removing a bill and the month note

**Files:**
- Create: `web/src/modules/expenses/useExpensesMonth.ts` (+ test), `web/src/modules/expenses/month/{MonthBillsTab,MonthBillRow,OneOffBillSheet}.tsx`, `web/src/modules/expenses/month/MonthBillsTab.test.tsx`, `web/src/modules/expenses/month/OneOffBillSheet.test.tsx`
- Modify: `web/src/modules/expenses/{ExpensesPage.tsx,hooks.ts,PayBillSheet.tsx}`, `web/src/modules/expenses/ExpensesPage.test.tsx`
- Delete: Phase 1's bills checklist component (its cases move to `MonthBillsTab.test.tsx`)

**Interfaces:**
- Consumes: Tasks 2 and 3's routes and `MonthView`; Task 5's `BillFields`; Phase 2's `NoteEditor`; Phase 1's `PeriodSwitcher`, `CheckRow`, `TileFrame`, `formatMonthYear`, `formatMonthName`, `formatDay`.
- `useExpensesMonth(): { month: string; today: string; state: PeriodState; setMonth(next: string): void }`: reads `?month=` (D6), keeps `tab`, pushes a history entry, drops the parameter for the current Baku month; `today` from `useToday()`.
- ExpensesPage: h1, tabs, then on Monthly bills only (Task 7 adds Analytics) a `PeriodSwitcher` with label `formatMonthYear(month)` over `This month`, `Last month` or `Next month` when one applies, and the step labels `Previous month` and `Next month`.
- Hooks: `useAddOneOffBill(month)` → `POST /api/expenses/months/<month>/bills`; `useRemoveMonthBill(month)` takes a `MonthBillView` → `DELETE /api/expenses/months/<month>/bills/<billId>` for a preview, else `DELETE /api/expenses/month-bills/<id>`, gone at once, restored on failure, and the month reloaded after a preview act or a 404; `useSaveMonthNote(month)` → `PUT /api/expenses/months/<month>/note`. Writes invalidate the month key and `['home']`.
- MonthBillsTab, in order: a blush `TileFrame` titled `December bills` with `2 of 5 paid` beside it; the line `Preview: these bills join January when it starts.` when any row is a preview; the rows; `Add a bill for December` (secondary pill) and `All bills`; a white `TileFrame` titled `Note` holding `<NoteEditor key={month} saved={view.note} onSave={…} placeholder="Anything to remember this month" />` (failure toast `Couldn’t save the note. Try again.`). Empty list: past `No bills were listed for November.`; current or future `No bills due in December. Add one for this month, or set up the ones you pay every month in All bills.`. Loading `SkeletonRows`; error `LoadError` `Couldn’t load this month’s bills.`. Another month's rows never stand in while one loads.
- MonthBillRow: `CheckRow` labelled with the name (truncated); meta the amount, then `Paid from <account>` (or `Paid Dec 3`), an `Overdue` white pill with pomegranate text when stored, unpaid and due before today, else `Due Dec 9`; tag `Preview` or `One-off`. Ticking an unpaid row opens `PayBillSheet`; unticking unpays (failure toast `Couldn’t undo the payment. Try again.`). An unpaid row has a 44 px remove button: `Remove <name> from December`, then `Tap again to remove <name>` for 3 s, then toast `Removed from December`; failure `Couldn’t remove the bill. Try again.`. A paid row has none.
- OneOffBillSheet `({ month, open, onClose })`: titled `Add a bill for December`; `BillFields`, then `Due date` (a date input limited to the month, starting on today when it is in the month, else the month's first day); submit `Add bill` / `Adding bill…`; toast `Bill added to December`; `not_in_month` shows `Pick a day in December.` under Due date.
- PayBillSheet: a preview pays through `usePayBill`'s preview route; copy unchanged (`Mark paid`, `Marked paid`).

- [ ] **Step 1: Write failing tests.**
  - `useExpensesMonth.test.ts` (or through `ExpensesPage.test.tsx`): `it('opens on this month and keeps another in ?month=, dropping it again on this month')`; `it.each(['?month=2026-13', '?month=2026-1', '?month=soon'])('shows this month for %s and asks for no other')`; `it('keeps the tab when the month changes')`.
  - `MonthBillsTab.test.tsx`:
    - `it('shows this month’s bills with how many are paid')`.
    - `it('steps to a future month, shows its bills as previews and says when they join')`.
    - `it('pays a preview bill through its bill and month, then reloads the month')`: `POST /api/expenses/months/2027-01/bills/bill-rent/pay`.
    - `it('shows a past month as history and says when nothing was listed')`.
    - `it('tags a one-off and an overdue bill, and truncates a 60-character name')` (Review Focus 5).
    - `it('removes a bill from the month with two taps')`; `it('removes a preview bill through its bill and month')`; `it('offers no remove on a paid bill')`; `it('puts the row back and says so when removing fails')`.
    - `it('shows the month’s note and saves an edit under Write')`.
    - `it('never shows the previous month’s bills while the next one loads')`.
  - `OneOffBillSheet.test.tsx`: `it('adds a bill for this month only')` (body `{ name: 'Plumber', amount: '60.00', currency: 'AZN', categoryId, accountId: null, dueDate: '2026-12-20' }`, toast `Bill added to December`); `it('starts on the month’s first day in another month and shows Pick a day in December. for not_in_month')`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: Verify and commit** `Turn Monthly bills into a stored list for any month, with future months as previews that can be paid early, one-off bills, removing a bill from one month, and a markdown month note`

---

### Task 7: Analytics, part one: the tab, spending pace, where it went and the last six months

**Files:**
- Create: `web/src/components/ChartTable.tsx`, `web/src/modules/expenses/analytics/{AnalyticsTab,PaceLines,PaceChart,CategoryDonut,SixMonths}.tsx`, `web/src/modules/expenses/analytics/{geometry,text,analyticsFixtures}.ts`, tests `analytics/{geometry,text}.test.ts`, `analytics/AnalyticsTab.test.tsx`
- Modify: `web/src/modules/expenses/{ExpensesPage.tsx,hooks.ts}`, `web/src/modules/expenses/tiles/{PaceTile,SpentTile}.tsx` (shared pieces), `web/src/components/Tile.tsx` (`titleStyle`), `web/src/lib/queries.ts` (`invalidateMoney` reloads `['analytics']`, no longer `['spending']`), `web/scripts/check-contrast.ts` (only if a new pair appears), `web/e2e/{board,setup}.spec.ts`
- Delete: the interim analytics (Phase 1's moved Spending page, its charts, `charts.ts`, their hooks and tests: `grep -rln "SpendingPage\|StackedColumns\|useSpending" web/src`), `server/src/modules/expenses/spending.ts`, the `/spending` route, `server/test/spending.test.ts`, shared `SpendingQuery` and `SpendingView`. Money's web `useNetworth` stays exported.

**Interfaces:**
- Consumes: Task 4's `AnalyticsView` and route; D6's month; Phase 1's `RollingNumber`, `TileFrame`, `useCurrency`, `RATES_MISSING_ERROR`, `LoadError`.
- `ChartTable({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] })`: a visually hidden `<table>` with that caption, for charts whose numbers aren't all visible as text (D8).
- `TileFrame` gains `titleStyle?: 'label' | 'heading'` (default `label`); `heading` draws the title at 16 px / 800 (mockup `.t h4`).
- Hook: `expensesKeys.analytics = (month: string, currency: DisplayCurrency) => ['analytics', month, currency] as const`; `useAnalytics(month, currency, enabled)`: `GET /api/expenses/analytics?month=<month>&currency=<currency>`, keeping the previous answer only while the same month loads in the other currency.
- `geometry.ts`:

```ts
/** x: day d of a common axis 1…max(daysInMonth, lastMonth.length) over [0, width]; y: value over [0, max of every value
 * and the projection] onto [height, 0] (all at height when that max is 0). Points 'x,y', rounded to integers. */
export function paceGeometry(
  series: { thisMonth: number[]; lastMonth: number[]; daysInMonth: number; projectedMinor: number | null },
  size: { width: number; height: number },
): { thisMonth: string; lastMonth: string; projection: string | null; last: { x: number; y: number } | null };
/** One stroke-dasharray slice per value: dash = value / total × circumference, offset = −(the dashes before it). */
export function donutSlices(values: readonly number[], circumference: number): { dash: number; offset: number }[];
/** At most `slots` slices: over-limit categories keep theirs, the largest others fill the rest but one, and the remaining
 * ones sum into { categoryId: null, name: 'Other categories', over: false } last (the seeded `Other` category is a
 * category like any other). Rows are keyed by position, since two can have a null categoryId. */
export function foldCategories(categories: readonly AnalyticsCategory[], slots?: number): AnalyticsCategory[]; // slots 7
export function barHeights(values: readonly number[], height: number): number[];
/** The major amount, no currency: whole under 1,000 ('840'); '2.9k', '3k' under a million; '1.2M' above. Rounded half
 * away from zero, '.0' dropped. */
export function compactAmount(minor: number): string;
```
- `text.ts`: `comparisonLabel(spentMinor: number, lastMonthToDateMinor: number, comparedTo: string): string | null` moves here from Phase 1's SpentTile with its wording (`12% less than by Nov 11`, `8% more than by Nov 11`, `The same as by Nov 11`, null at 0); `mostExpensiveSentence(months: AnalyticsMonth[]): string | null` → `November was your most expensive month of these six.` (ties to the later month; null when all are 0); `nothingSpent(month: string, state: 'past' | 'current'): string` → `Nothing spent in December yet.` / `Nothing was spent in November.`.
- `PaceLines({ thisMonth, lastMonth, daysInMonth, projectedMinor, tone }: { …; tone: 'light' | 'dark' })`: an `aria-hidden` SVG from `paceGeometry`; `light` (Home's pace tile, white): this month solid teal, last month dashed `ink/30`, no projection; `dark` (Analytics, teal tile): this month solid butter with a butter dot at its last point, last month dashed mint, the projection dotted butter at 55 %. PaceTile and SpentTile now use `PaceLines` and `comparisonLabel`; their tests stay green.
- AnalyticsTab (`?tab=analytics`): the `PeriodSwitcher` now shows on both tabs. A future month shows `January 2027 hasn’t started yet.` and asks for nothing; an error shows `LoadError` with `RATES_MISSING_ERROR` for `rates_missing`, else `Couldn’t load analytics.`, with Try again; while pending, plain tiles at the charts' heights. Charts in the mockup's order and tones:
  - PaceChart, teal tile, label `Spent so far` (current) or `Spent in November` (past); the total as a `RollingNumber` at 40 px / 800; a mint pill with teal text from `comparisonLabel`; `PaceLines` `dark`; a legend `December` (solid) and `November` (dashed); `At this pace, about $3,620.00 by Dec 31.` for the current month only; `ChartTable` captioned `Spending pace, December 2026` with head `Day`, `December`, `November` and a row per day (`—` past the end of a series).
  - CategoryDonut, white tile titled `Where it went`: the donut (radius 40, stroke 18, colours in the chart-tone order) with the total in the middle; beside it a list labelled `Spending by category` of `foldCategories` rows (swatch, name truncated, amount), an over one reading `$95.00, over` in pomegranate; empty `nothingSpent(…)`.
  - SixMonths, mint tile titled `Last six months`: `mostExpensiveSentence`; rounded teal bars (`barHeights`) with `compactAmount` above and the short month under; the current month's bar shows its spending filled and `pace.projectedMinor` as a dashed outline; `ChartTable` captioned `Spending in the last six months` (`Month`, `Spent`); all zero → `No spending in these six months.`.

- [ ] **Step 1: Write failing tests.**
  - `geometry.test.ts`: `paceGeometry({ thisMonth: [100, 200], lastMonth: [100, 300, 400], daysInMonth: 3, projectedMinor: 400 }, { width: 300, height: 100 })` → `thisMonth: '0,75 150,50'`, `lastMonth: '0,75 150,25 300,0'`, `projection: '150,50 300,0'`, `last: { x: 150, y: 50 }`; all zeros → every y is 100, projection null when `projectedMinor` is null. `donutSlices([1, 1, 2], 100)` → `[{ dash: 25, offset: 0 }, { dash: 25, offset: -25 }, { dash: 50, offset: -50 }]`; `[0, 0]` → `[]`. `foldCategories` of nine with the eighth over → six kept including the over one, plus `Other categories` summing the two smallest others; seven or fewer → unchanged. `barHeights([0, 50, 100], 80)` → `[0, 40, 80]`; all zero → zeros. `compactAmount`: `84000` → `'840'`, `290000` → `'2.9k'`, `300000` → `'3k'`, `299950` → `'3k'`, `123456789` → `'1.2M'`.
  - `text.test.ts`: the three comparison wordings and null; `mostExpensiveSentence` with a tie and all zeros; both `nothingSpent` forms.
  - `AnalyticsTab.test.tsx` (fixtures from `analyticsView(overrides)`):
    - `it('asks for the month and currency on screen and shows the pace, the categories and six months')`: `GET /api/expenses/analytics?month=2026-12&currency=USD`.
    - `it('follows the month switcher and the currency')`.
    - `it('says a future month hasn’t started and asks for nothing')`.
    - `it('shows the rates message for rates_missing and Couldn’t load analytics. otherwise, with Try again')`.
    - `it('never shows another month’s charts while the next one loads')`.
    - `it('shows spent so far, the comparison, the projection and a table of daily totals')`; `it('shows a past month’s total with no projection')`.
    - `it('lists categories largest first, flags one over its limit and folds the rest into Other categories')`; `it('truncates a 60-character category name')` (Review Focus 5).
    - `it('shows six months with this one so far and its projection, and names the most expensive')`.
    - `it('says what is missing in a month with nothing spent, with no NaN anywhere')` (Review Focus 4: no text matches `/NaN|Infinity/`).
- [ ] **Steps 2–4.**
- [ ] **Step 5: e2e.** `board.spec.ts` "look at spending" checks `Spent so far` and the `Where it went` list on Expenses → Analytics; `setup.spec.ts`'s empty Analytics reads `Nothing spent in <this month> yet.`. Screenshots keep their names.
- [ ] **Step 6: Verify and commit** `Replace the interim analytics with the spending pace, where it went and the last six months, following the month switcher and the currency, with a hidden table behind each chart`

---

### Task 8: Analytics, part two: day by day, bills against everyday spending, income against spending and the biggest expenses

**Files:**
- Create: `web/src/modules/expenses/analytics/{DayByDay,BillsSplit,IncomeChart,BiggestList}.tsx`
- Modify: `web/src/modules/expenses/analytics/{AnalyticsTab.tsx,geometry.ts,text.ts}` and their tests, `web/scripts/check-contrast.ts`
- Test: `analytics/{geometry,text}.test.ts`, `analytics/AnalyticsTab.test.tsx`

**Interfaces:**
- Consumes: Task 7's tab, `ChartTable`, `TileFrame` `heading`, `nothingSpent`, `barHeights`; `isoWeekday`.
- `geometry.ts` gains:

```ts
/** blanks: Monday-first cells before the 1st. A day past days.length is 'future'; 0 spent is level 0; otherwise
 * ceil(4 × minor / max). */
export function calendarCells(month: string, days: readonly number[]): {
  blanks: number;
  cells: { day: number; minor: number | null; level: 0 | 1 | 2 | 3 | 4 | 'future' }[];
};
```
- `text.ts` gains `costliestSentence(costliest: AnalyticsCalendar['costliest'], currency: DisplayCurrency): string | null` → `Fridays cost you the most, about $187.00 each.` (plural day names `Mondays` … `Sundays`); `keptSentence(months: AnalyticsIncomeMonth[]): string | null`, on the last month L with its kept share `round((income − spent) × 100 / income)` and the first earlier month F with income: `You kept 32% of November’s income, down from 44% in September.` (`up from`, `the same as in September`), `You kept 32% of November’s income.` without F, `You spent 12% more than November’s income.` below zero, `No income recorded in November.` when L has none, null when every month is zero.
- DayByDay, butter tile titled `Day by day`: `costliestSentence`; a seven-column grid headed `M T W T F S S` (`aria-hidden`), `blanks` empty cells, then a cell per day with `data-level`: level 0 `bg-ink/6`, 1–4 ink at 12, 28, 55 and 100 % (day numbers in ink on 0–2 and white on 3–4), `future` a dashed `ink/25` border with `text-ink/72`, today outlined in ink; `ChartTable` captioned `Spending by day, December 2026` (`Day`, `Spent`), days through `asOf`. `check-contrast.ts` gains the composited pairs white on ink 55 % over butter and ink on ink 28 % over butter (teach it to composite a fill over the tile colour if it can't yet).
- BillsSplit, blush tile titled `Bills against everyday spending`: a 26 px rounded bar of two segments, bills in ink with white text and everything else in white at 65 % with ink text, each with its rounded share (the other gets 100 minus it; a zero side is left out); the line `Monthly bills $340.00` and `Everything else $944.00`; both zero → `nothingSpent(…)`.
- IncomeChart, lilac tile titled `Income against spending`: `keptSentence`; per month an income bar in ink at 18 % beside a spent bar in ink, scaled together, the short month under each; a legend `Income` and `Spent`; `ChartTable` captioned `Income and spending by month` (`Month`, `Income`, `Spent`, `Kept`); all zero → `No income or spending in these months.`.
- BiggestList, white tile titled `Biggest this month` (`Biggest in November` for a past month): a list of rows, each the title (truncated), under it `Shopping, Dec 4, Kapital Bank`, plus `, 340.00 ₼` when `nativeCurrency` isn't the display currency, and the amount; empty `nothingSpent(…)`.

- [ ] **Step 1: Write failing tests.**
  - `geometry.test.ts`: `calendarCells('2026-12', [0, 100, 400, 50])` → `blanks: 1`, levels `[0, 1, 4, 1]`, then 27 `future` cells; `calendarCells('2027-02', [])` → `blanks: 0`, 28 `future`; `calendarCells('2026-11', Array(30).fill(0))` → `blanks: 6`, all level 0.
  - `text.test.ts`: `costliestSentence` for Friday and null; every `keptSentence` branch, including income 0 in the last month and a negative share.
  - `AnalyticsTab.test.tsx`: `it('shades each day by spending, outlines today, dashes the days to come and names the costliest weekday')` (cells read by `data-level`, the table's rows); `it('splits bills from everything else in shares that add up to 100')` (26 % and 74 %; one side zero → one segment at 100 %); `it('shows income against spending with the share kept')`; `it('lists the biggest expenses with category, date and account, and the account’s own amount in another currency')`; `it('truncates a 60-character expense title and fits 1,234,567.89 ₼')` (Review Focus 5); `it('says what is missing in each chart for an empty month')` (Review Focus 4).
- [ ] **Steps 2–4.**
- [ ] **Step 5: Look at it.** Run `npm run e2e -- --project=chromium-reduced-motion` and compare Expenses → Analytics at 390 px with `analytics.html`: tile tones and order, radii, type sizes, the donut and calendar proportions, no grey shadows, no all-caps, nothing scrolling sideways. Fix what differs.
- [ ] **Step 6: Verify and commit** `Complete Analytics with the day-by-day calendar and costliest weekday, bills against everyday spending, income against spending with the share kept, and the biggest expenses`

---

### Task 9: End to end, the phone pass and docs

**Files:**
- Create: `web/e2e/expenses.spec.ts`
- Modify: `web/e2e/screenshots/**`, `CLAUDE.md`, `README.md`

- [ ] **Step 1: e2e** in `expenses.spec.ts` (`test.describe.configure({ mode: 'serial' })`, `resetDatabase` before all, each test `logIn` then `goTo(page, 'Expenses')`; months relative to today in Baku; `expectPhoneLayout` on every screen):
  - `All bills` → `Add bill`: `Rent`, `800`, AZN, Monthly, day 1 → `Bill added`; the row reads `Monthly on the 1st`. Open Rent: `Fills monthly bills` is on; switch off → `Bill switched off.`; on → `Bill switched on. Starts <next month’s 1st>.`. Screenshots `bills` and `bill`.
  - Monthly bills: this month lists Claude, Rent and Spotify; tick Rent → `Mark paid` → `Marked paid`, Rent ticked; Home's bills tile reads `1 of 3`.
  - `Add a bill for <month>`: `Plumber`, `60`, due the 20th → `Bill added to <month>`, tagged `One-off`.
  - Remove Spotify with two taps → `Removed from <month>`; after a reload it stays gone; it still previews next month.
  - `Next month`: rows tagged `Preview` under the preview line; tick Claude → `Mark paid`; after a reload no row says `Preview`.
  - The month note: `Write`, `**Rent** goes up in January` → `Preview` shows `Rent` bold.
  - Analytics on this month: `Spent so far`, the pace comparison, `Where it went` listing the categories, the six months, the calendar, the split, income and the biggest list; the hidden table `Spending pace, <Month Year>` holds today's row; `Previous month` shows the past month with no projection; AZN switches every figure. Screenshot `analytics`.
  - Long content (Review Focus 5): a bill named with 60 characters and an AZN expense of `1234567.89` → Monthly bills, Bills, Analytics and Home pass `expectPhoneLayout`. Screenshot `expenses-long`.
- [ ] **Step 2: Screenshots.** Run `npm run e2e`; stage the new and changed screenshots (`git status web/e2e/screenshots`).
- [ ] **Step 3: Look at it.** Compare the Monthly bills, Bills, bill, Analytics and Home screenshots at 390 px with `analytics.html`, `dashboard.html` and `visual-direction.html`: blush bills and mint spending tiles, radii, pills, type sizes, sentence case, no grey shadows, 44 px targets, nothing behind the nav or Add expense, focus rings visible, preview rows quieter than stored ones (`text-ink/72` is the floor). Fix what differs.
- [ ] **Step 4: Docs.** `CLAUDE.md`: the Bills bullet becomes the bills template (`active_from` switch, archiving, `MonthSchedule` over the `cadence`/`due_day`/`due_month` columns), stored month lists in `month_bills` filled by `ensureMonth` (`billsStore`, the 1st-of-month 00:05 job, previews, store-on-act, dropped rows, one-offs), payments linked by `transactions.month_bill_id` and still unique per bill and month, month notes, and Analytics as one `GET /api/expenses/analytics` built from pure chart functions shared with the Home tiles; Domain invariants: "income charts count only `income` rows"; Migrations: the latest tag is `0007_expenses_month_notes`. `README.md`: the feature list names bills with schedules, month lists with one-offs and notes, and the seven analytics charts.
- [ ] **Step 5: Verify and commit** `Cover bills, month lists and analytics end to end on a phone, refresh the screenshots, and document stored month lists and analytics`

---

## Interfaces for later phases

Phase 4 (Goals) needs little from this phase; these are the names it may meet.

- **Migrations:** the latest tag after this phase is `0007_expenses_month_notes`, so the goals migration is `0008_goals_table`, and a goals migration test starts from `migrateThrough(db, '0007_expenses_month_notes')`.
- **Home:** tile ids, orders, sizes and data shapes are unchanged (`expenses-bills` 40, `expenses-pace` 60, `expenses-spent` 70); 50 stays free for Goals. `invalidateMoney(client)` now also reloads `['bills-month']`, `['bill']` and `['analytics']`.
- **Query keys** used by Expenses: `['bills', 'active' | 'all']`, `['bill', id]`, `['bills-month', month]`, `['analytics', month, currency]`. Goals' `['goals', …]` doesn't clash.
- **Server, `server/src/modules/expenses/public.ts`:** `monthFor(db, month, today): Promise<MonthView>` (in place of Phase 1's `checklistFor`), `computeLimits(...)`, `spendingPace(points, today)`. The toolkit's month user is `server/src/modules/expenses/months/lists.ts` (`BillCandidate`, `billsStore(db)`, `ensureMonth(db, month, today, mode)`) with `EXPENSES_JOBS` (`'ensure this month'`, `'5 0 1 * *'`); a module with a month list can copy it.
- **Server, `server/src/modules/money/public.ts` gains:** `NewTransaction.monthBillId`, `ExpenseRow.monthBillId`, `monthBillPayments(db, ids)`, `deleteMonthBillPayment(db, id)`, `billPaymentHistory(db, billId)`, `type IncomeRow`, `incomeBetween(db, from, to)`, `accountNames(db)`. `billPayments` and `deleteBillPayment` are gone.
- **Web components:** `ChartTable({ caption, head, rows })` (a visually hidden data table behind a chart) and `TileFrame`'s `titleStyle: 'label' | 'heading'`. `PeriodSwitcher` now also steps months on Expenses (`Previous month` / `Next month`).
- **Shared:** `BillCreate`, `BillPatch`, `BillsQuery`, `BillPay`, `OneOffBillCreate`, `AnalyticsQuery`; `BillView`, `BillDetailView`, `BillPaymentView`, `MonthBillView`, `MonthView`, `AnalyticsView` and its parts. `ChecklistItem`, `ChecklistQuery`, `BillSchedule`, `SpendingQuery` and `SpendingView` are gone.
