# Board Playground, Phase 2: Checklist Templates, Schedules and Markdown Notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the shared list toolkit (periods, schedules, on/off starts, stored lists ensured once per period with previews of future ones, dropped markers, markdown notes) and, on it, the Checklist module: one flat list per day filled from switched-on templates, templates managed on their own pages, Fill from template, carry-over of one-off to-dos, and a markdown day note.

**Architecture:** Pure rules live in `shared/` (`periods.ts`, `schedules.ts`, `notes.ts`). The server keeps one generic rule engine, `ensurePeriod` in `server/src/lists/ensure.ts`, which each module feeds through a small `PeriodListStore` over its own tables; Checklist is the first user, Phase 3's bills the second. Checklist's templates and template items are new tables; `day_items` gains a template link and a dropped marker, so a day's list stays stored rows copied from templates, and a future day is those rows plus computed preview items. The web gets a safe `Markdown` renderer and a `NoteEditor` in `web/src/components/`, plus `Switch` and `ReorderList`, and the checklist module gains the Templates pages.

**Tech Stack:** As in Phase 1 (Express 5, Drizzle 0.45 on Postgres 17, React 19, React Router 8, TanStack Query 5, Motion, Tailwind 4, Vitest, Playwright). New web dependencies: `react-markdown@^10.1.0`, `remark-gfm@^4.0.1`, `remark-breaks@^4.0.0` (Task 8 says why).

**Spec:** `docs/superpowers/specs/2026-12-11-board-playground-design.md`, sections "Shared toolkit: templates, schedules, notes, archiving" and "Checklist module (daily checklist)", plus the Home tiles 1, 3 and 9. `docs/superpowers/specs/2026-12-08-budget-tracker-design.md` stays the authority for what the new design doesn't change. Phase 1's plan, `docs/superpowers/plans/2026-12-11-board-playground-1-foundation.md`, fixes the module contract this plan builds on (its "Interfaces for later phases"); plan against it, not against a half-built tree.

**Execution:** strictly sequential on `feat/playground`, after Phase 1 has landed, one fresh implementer per task, each starting from the previous task's commit.

## Global Constraints

- TypeScript in every package, single quotes, 120 columns (`.prettierrc.json`). The only new dependencies are the three web packages above.
- Commits: one plain sentence saying what changed and why. No AI-attribution trailers of any kind: no `Co-Authored-By`, no "Generated with". Never push. Never create or commit a `.env`. Stage only the files the task changed (`git add <paths>`, never `git add -A`): other plan files may sit untracked in the tree.
- Tests never call the network: server tests build apps with `createApp(await testDeps(), testModules())`, web tests use `mockApi` (an unrouted request fails), e2e uses the crypto stub on :4200.
- One migration in this phase, `0003_checklist_templates`. No migration that can run in the same batch as `0002` uses the `'wallet'` enum value; a migration never uses an enum value it adds. Anything that empties tables goes through `server/test/db-guard.ts`.
- CLAUDE.md's invariants hold: money in integer minor units, only `expense` rows count as spending, dates are `YYYY-MM-DD` strings with UTC arithmetic, "today" comes from the injected `Clock` on the server (APP_TZ) and from Baku time on the web, a module reaches another only through its `public.ts`.
- Module rules from Phase 1 hold: Checklist's API lives under `/api/checklist`, its tables in `server/src/modules/checklist/schema.ts`, its shared schemas and types in `shared/src/modules/checklist/`. The toolkit is platform code (`shared/src/*.ts`, `server/src/lists/`, `web/src/components/`, `web/src/lib/`) and imports no module.
- Archiving (brief): a nullable `archived_at timestamptz`; the API takes `{ archived: boolean }` in the item's PATCH; lists hide archived rows unless asked (`?all=1`, as `/api/money/accounts` does); the web shows them in `web/src/components/ArchivedGroup.tsx` with a restore action.
- Copy: sentence case, the typographic apostrophe ’, no all-caps labels, one name per action through its flow ("Add template" → "Template added"), empty states that say what to do.
- Motion and look: Phase 1's Playground tokens and shapes (checklist tone `butter`, white tiles `rounded-[26px]`, pills `rounded-full`, `text-ink/72` secondary text); checks draw, list items animate in and out, sheets slide up, all off under `prefers-reduced-motion`; no grey drop shadows.
- Every task ends green: `npm run typecheck`, `npm test`, `npm run e2e` (chromium, chromium-reduced-motion, webkit), `npx tsx web/scripts/check-contrast.ts`, `npx tsx web/scripts/check-font.ts`, with nothing left listening on 4100, 4200 or 5273. Server tests need `npm run db:up`.

**Step conventions** (as in Phase 1): "Steps 2–4" means: run the task's new or changed tests and watch them fail for the stated reason; implement what the Interfaces block says; run them again and watch them pass. "Verify" is the full green line above. When an endpoint changes, its server tests, web callers, `mockApi` keys and e2e routes change in the same task. Server tests use `TEST_TODAY = '2026-12-08'`, a Tuesday; to move time, pass `clock: fixedClock(TEST_TODAY)` to `testDeps` and call `clock.advance(ms)`.

## Decisions this plan settles

The design leaves these open; every task follows them.

- **D1. Future days.** Reading a day never stores anything except today. A future day shows its stored rows, then a preview item for each template item due that day that has no row yet. Acting on a future day (adding a to-do, Fill from template, ticking or removing a preview item) first stores every due item, then acts. A past day is never filled.
- **D2. Template changes start tomorrow.** Each template item has its own `active_from`: the template's creation date for items it was created with, tomorrow for items added or restored later. Changing a template's schedule, switching it on, or restoring an archived template that was on moves its `active_from` to tomorrow at the earliest. Every template write first ensures today, so today's list is built from the templates as they were. A new template joins today because it is created active from today and today is ensured again after the insert.
- **D3. Removing a template to-do from a day** sets `dropped_at` on that row; it never comes back by itself. Removing a one-off still deletes the row, as today.
- **D4. Fill from template** adds the template's non-archived items to the day whatever its schedule or switch, skips items already on that day, and brings back items dropped from that day (in their old place). An archived template can't be used.
- **D5. Order.** Carried one-offs stay on top in their own order and can't be dragged on a later day (as today). The day's own rows, template and one-off alike, are one order the owner drags. Preview items come last, in template order, and can't be dragged until stored. New rows go to the end.
- **D6. Archiving a template** keeps its on/off state; it just stops filling while archived (see D2 for restore).
- **D7. Schedules** are stored as one `jsonb` column holding a `DaySchedule`; weekdays are ISO numbers, 1 Monday to 7 Sunday.
- **D8. Markdown.** `react-markdown` with GFM (bare addresses become links) and `remark-breaks` (a single line break stays a line break, so notes written before this phase read as they did). Raw HTML is skipped, images show as links (nothing loads from outside), headings drop two levels. The note editor opens on Preview when a note exists and on Write when it is empty. Home's note tile uses a shared plain-text reading of the markdown.
- **D9. The migration is additive.** Old `day_items` rows are one-off to-dos (no template link) and `day_notes` rows are markdown notes as they are; no data is rewritten.

## Review Focus

1. **A note written before this phase** (plain lines separated by single line breaks, Azerbaijani letters) → it reads line by line in Preview and on the Home tile, exactly as typed. Pinned in Task 7 (`noteLines` keeps a plain note) and Task 8 (`keeps a plain note’s single line breaks`).
2. **A template edited the same day its items landed** (an item renamed or added, the schedule changed, switched off and on, archived) → today's list doesn't change at all; the change shows from tomorrow's preview on. Pinned in Task 5.
3. **Several ensures of the same day at once** (Home's three checklist tiles, the Checklist page and the 00:05 job in the same second) → each template item appears once. Pinned in Task 5.
4. **Acting on a preview that is no longer planned** (Saturday's preview open, the template switched off in another tab, then a tick or a removal on Saturday) → the server answers 404, the web says `Couldn’t update the to-do. Try again.` and reloads Saturday, which no longer shows it. Pinned in Task 5 (server) and Task 10 (web).
5. **Hostile or awkward markdown** (`<script>`, `<img onerror>`, `javascript:` links, a wide table, a 300-character address) → nothing runs, nothing loads from outside, links open in a new tab, nothing overflows a 390 px screen. Pinned in Task 8 and Task 11 (e2e phone layout).

---

## File structure (end of phase 2)

```
shared/src/periods.ts                         PeriodKind, periodKey/Start/End, next/previousPeriod, isPeriodKey
shared/src/schedules.ts                       DaySchedule, MonthSchedule, ListSchedule, occurrenceIn, start rules, periodState
shared/src/notes.ts                           NoteBody, NOTE_MAX_LENGTH, noteLines, noteExcerpt
shared/src/dates.ts                           + isoWeekday
shared/src/modules/checklist/                 + template schemas and views, FillBody, FillResult; DayItemView + 2 fields
server/src/lists/ensure.ts                    ListCandidate, PeriodListStore, EnsureMode, EnsureResult, dueCandidates, ensurePeriod
server/src/db/columns.ts                      + archivedAt, droppedAt, activeFrom
server/src/modules/checklist/                 schema (+2 tables), templates, templateRoutes, lists, fill, jobs, service, dayview
server/drizzle/0003_checklist_templates.sql
server/test/migrations.ts                     freshTestDatabase, migrateThrough
web/src/components/                           Markdown, NoteEditor, Switch, ReorderList (+ tests)
web/src/lib/schedule.ts                       scheduleLabel, ordinal, startsLabel
web/src/modules/checklist/                    ChecklistPage, FillSheet, hooks; templates/{TemplatesPage,TemplatePage,TemplateSheet,DaySchedulePicker,hooks}
web/e2e/checklist-templates.spec.ts
```

---

### Task 1: Periods

**Files:**
- Create: `shared/src/periods.ts`, `shared/test/periods.test.ts`
- Modify: `shared/src/dates.ts`, `shared/src/index.ts`, `shared/test/dates.test.ts`

**Interfaces:**
- Produces (exactly the brief's names):

```ts
// shared/src/dates.ts
/** 1 for Monday … 7 for Sunday (ISO 8601). */
export function isoWeekday(date: string): number;
// shared/src/periods.ts
export type PeriodKind = 'day' | 'week' | 'month' | 'year';
export const PERIOD_KINDS: readonly PeriodKind[];
export function periodKey(kind: PeriodKind, date: string): string; // '2026-12-11' | '2026-W50' | '2026-12' | '2026'
export function periodStart(kind: PeriodKind, key: string): string; // inclusive ISO date
export function periodEnd(kind: PeriodKind, key: string): string; // inclusive ISO date
export function nextPeriod(kind: PeriodKind, key: string): string;
export function previousPeriod(kind: PeriodKind, key: string): string;
export function isPeriodKey(kind: PeriodKind, key: string): boolean;
```
- Weeks are ISO 8601: Monday start; a week belongs to the year of its Thursday; week numbers are two digits. All arithmetic on date strings in UTC through `addDays` and `lastDayOfMonth`. A key `isPeriodKey` refuses makes start, end, next and previous throw `RangeError('Not a <kind> key: <key>')`; `periodKey` throws `RangeError('Not a date: <date>')` for an impossible date.

- [ ] **Step 1: Write failing tests** in `periods.test.ts` (and `isoWeekday` in `dates.test.ts`: `2026-12-07` → 1, `2026-12-11` → 5, `2026-12-13` → 7):
  - `it('names the day, week, month and year of a date')`: `2026-12-11` → `2026-12-11`, `2026-W50`, `2026-12`, `2026`; weeks `2026-12-28` → `2026-W53`, `2027-01-01` → `2026-W53`, `2027-01-04` → `2027-W01`, `2024-12-30` → `2025-W01`.
  - `it('gives each period’s first and last day')`: week `2026-W50` → `2026-12-07`…`2026-12-13`; `2026-W53` → `2026-12-28`…`2027-01-03`; `2025-W01` → `2024-12-30`…`2025-01-05`; month `2028-02` → `2028-02-01`…`2028-02-29`, `2026-02` ends `2026-02-28`; year `2026` → `2026-01-01`…`2026-12-31`; a day starts and ends on itself.
  - `it('steps to the next and the previous period')`: week `2026-W53` → `2027-W01` and back; `2025-W52` → `2026-W01`; month `2026-12` → `2027-01` and back; day `2026-12-31` → `2027-01-01`; previous day of `2028-03-01` → `2028-02-29`; year `2026` → `2027`.
  - `it.each` for `isPeriodKey`: true for `('day', '2028-02-29')`, `('week', '2026-W53')`, `('month', '2026-12')`, `('year', '2026')`; false for `('day', '2026-02-29')`, `('day', '2026-12-1')`, `('week', '2025-W53')`, `('week', '2026-W00')`, `('week', '2026-W54')`, `('week', '2026-W5')`, `('month', '2026-13')`, `('month', '2026-00')`, `('year', '26')`, `('year', '20261')`.
  - `it('throws a RangeError for a key that is not one')`: `periodStart('week', '2025-W53')` → `Not a week key: 2025-W53`.
  - `it('puts every day of 2020–2030 inside its week, which starts on a Monday, and round-trips next and previous')`: a loop over every date.
- [ ] **Steps 2–4.**
- [ ] **Step 5: Verify and commit** `Add shared periods for days, ISO weeks, months and years, so checklist, bills and goals count periods the same way`

---

### Task 2: Schedules and the start rules

**Files:**
- Create: `shared/src/schedules.ts`, `shared/test/schedules.test.ts`
- Modify: `shared/src/index.ts`

**Interfaces:**
- Consumes: Task 1's periods and `isoWeekday`.
- Produces:

```ts
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const; // ISO: 1 Monday … 7 Sunday
export type Weekday = (typeof WEEKDAYS)[number];
export const DAY_SCHEDULE_KINDS = ['daily', 'weekdays', 'weekends', 'days'] as const;
export const MONTH_SCHEDULE_KINDS = ['monthly', 'yearly'] as const;
// zod schemas with types of the same name (z.infer), strict objects, discriminated on `kind`:
export const DaySchedule; // { kind: 'daily' } | { kind: 'weekdays' } | { kind: 'weekends' } | { kind: 'days'; days: Weekday[] }
export const MonthSchedule; // { kind: 'monthly'; day: 1..31 } | { kind: 'yearly'; month: 1..12; day: 1..31 }
export const ListSchedule; // DaySchedule | MonthSchedule
export type PeriodState = 'past' | 'current' | 'future';
/** The kind of list a schedule fills: day schedules fill days, monthly and yearly ones fill months. */
export function scheduleKind(schedule: ListSchedule): 'day' | 'month';
/** The date inside period `key` (of the schedule's kind) that the schedule falls on, or null. A day past the month's end means its last day. Throws RangeError for a key of another kind. */
export function occurrenceIn(schedule: ListSchedule, key: string): string | null;
/** `active_from` for something created today: the start of the current period. */
export function activeFromOnCreate(kind: PeriodKind, today: string): string;
/** `active_from` for something switched on today: the start of the first period that begins tomorrow or later. */
export function activeFromOnSwitchOn(kind: PeriodKind, today: string): string;
/** Switched on (activeFrom not null) and started by the period's first day. */
export function isActiveIn(activeFrom: string | null, kind: PeriodKind, key: string): boolean;
export function periodState(kind: PeriodKind, key: string, today: string): PeriodState;
```
- `days` must be 1 to 7 weekdays in strictly ascending order: an empty list fails with `Pick at least one day.`, an unsorted or repeated one with `List each day once, Monday first.`. A yearly `{ month: 2, day: 30 }` is valid and falls on Feb 28 or 29.

- [ ] **Step 1: Write failing tests** in `schedules.test.ts`:
  - `it('matches day schedules over the week of Dec 7, 2026')`: daily → all seven; weekdays → Dec 7–11; weekends → Dec 12, 13; `days [1, 3, 5]` → Dec 7, 9, 11; a match returns the date itself, a miss null.
  - `it('puts day 31 on the last day of a short month')`: monthly 31 → `2026-02-28`, `2028-02-29`, `2026-04-30`, `2026-12-31`; monthly 1 in `2027-01` → `2027-01-01`.
  - `it('falls on Feb 29 only in leap years, and only in its month')`: yearly `{ month: 2, day: 29 }` → `2027-02-28`, `2028-02-29`, null for `2027-03`; yearly `{ month: 12, day: 15 }` in `2026-12` → `2026-12-15`.
  - `it('throws for a period of the wrong kind')`: daily with `2026-12`, monthly with `2026-12-11`.
  - `it('starts what is created today in the current period')`: day `2026-12-11` → `2026-12-11`; month → `2026-12-01`.
  - `it('starts what is switched on today from tomorrow, or the first period after it')`: day `2026-12-11` → `2026-12-12`, `2026-12-31` → `2027-01-01`; month `2026-12-11` → `2027-01-01`, `2026-11-30` → `2026-12-01`, `2026-12-31` → `2027-01-01`; week `2026-12-11` → `2026-12-14`, `2026-12-13` → `2026-12-14`; year `2026-12-31` → `2027-01-01`.
  - `it('is active only once switched on and started')`: `(null, 'day', '2026-12-11')` false; `('2026-12-12', 'day', '2026-12-11')` false, `'2026-12-12'` true; `('2027-01-01', 'month', '2026-12')` false, `'2027-01'` true; `('2026-12-01', 'month', '2026-12')` true.
  - `it('tells past, current and future periods apart')`: days around `2026-12-11`; month `2026-12` is current on `2026-12-31`, `2027-01` future.
  - `it('validates schedules')`: accepts `{ kind: 'days', days: [1, 3, 5] }`; rejects `days: []` (message `Pick at least one day.`), `[5, 1]`, `[1, 1]`, `[0]`, `[8]`, `{ kind: 'daily', days: [1] }`, `{ kind: 'monthly', day: 32 }`, `{ kind: 'yearly', month: 13, day: 1 }`, `{ kind: 'yearly', day: 1 }`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: Verify and commit** `Add shared list schedules (every day, weekdays, weekends, chosen days, monthly, yearly) with the rules for when a list starts, so templates and bills fill the same way`

---

### Task 3: The server list toolkit: ensurePeriod

**Files:**
- Create: `server/src/lists/ensure.ts`, `server/test/lists.test.ts`
- Modify: `server/src/db/columns.ts`

**Interfaces:**
- Consumes: Task 2's `ListSchedule`, `PeriodState`, `occurrenceIn`, `isActiveIn`, `periodState`, `scheduleKind`.
- Produces:

```ts
// server/src/lists/ensure.ts
export type ListCandidate = {
  /** The template item a stored row copies; a row is unique per (template item, period). */
  templateItemId: string;
  schedule: ListSchedule;
  /** The later of the template's and the item's start; null while the template is switched off. */
  activeFrom: string | null;
};
export type PeriodListStore<C extends ListCandidate> = {
  kind: PeriodKind;
  /** Every candidate in list order: items not archived, of templates not archived. */
  candidates(): Promise<C[]>;
  /** Stores a row for each candidate that has none in the period (a dropped row counts as one), after the period's
   * other rows, in the given order; idempotent under concurrent calls (unique index, ON CONFLICT DO NOTHING).
   * Returns how many rows it stored. */
  insertMissing(key: string, due: readonly C[]): Promise<number>;
};
export type EnsureMode = 'read' | 'act';
export type EnsureResult<C> = { state: PeriodState; due: C[]; stored: number };
/** The candidates active in the period whose schedule falls in it, in their order. */
export function dueCandidates<C extends ListCandidate>(candidates: readonly C[], kind: PeriodKind, key: string): C[];
/** past: reads and stores nothing ({ due: [], stored: 0 }). current: stores the missing due rows in either mode.
 * future: 'read' only returns the due candidates (the preview); 'act' stores them too. */
export function ensurePeriod<C extends ListCandidate>(
  store: PeriodListStore<C>, key: string, today: string, mode: EnsureMode,
): Promise<EnsureResult<C>>;
```
- `server/src/db/columns.ts` gains the column conventions: `archivedAt()` = nullable `timestamp('archived_at', { withTimezone: true })`, `droppedAt()` = nullable `timestamp('dropped_at', { withTimezone: true })`, `activeFrom()` = nullable `date('active_from', { mode: 'string' })` (null means switched off).

- [ ] **Step 1: Write failing tests** in `lists.test.ts`, with no database: a fake store recording `candidates` and `insertMissing` calls, `kind: 'day'`, candidates `daily` (active `2026-12-08`), `weekends` (active `2026-12-08`), `daily` switched off (`null`) and `daily` starting `2026-12-10`:
  - `it('stores the due items of the current period, on a read too')`: key `2026-12-08` (a Tuesday), today the same, mode `read` → `insertMissing('2026-12-08', [the first])`, `{ state: 'current', stored: n }`.
  - `it('never reads or stores a past period, even when acting')`: key `2026-12-07` → no calls, `{ state: 'past', due: [], stored: 0 }`.
  - `it('previews a future period on a read and stores it when acting')`: key `2026-12-12` → `due` holds the first, the weekends one and the late starter in their order; `read` calls no `insertMissing`, `act` calls it with them.
  - `it('leaves out switched-off, not-yet-started and non-matching candidates')`.
  - `it('works for months: a yearly item is due only in its month')`: `kind: 'month'`, monthly day 31 and yearly `{ month: 1, day: 1 }`, key `2027-01` → both; `2027-02` → the monthly one.
- [ ] **Steps 2–4.**
- [ ] **Step 5: Verify and commit** `Add the server list toolkit that decides when a period’s list is stored, previewed or left alone, so every templated list follows one set of rules`

---

### Task 4: Template tables, the migration and the templates API

**Files:**
- Modify: `server/src/modules/checklist/{schema,routes}.ts`, `shared/src/modules/checklist/{schemas,types,index}.ts`
- Create: `server/src/modules/checklist/{templates,templateRoutes}.ts`, `server/drizzle/0003_checklist_templates.sql` with `server/drizzle/meta/0003_snapshot.json` and the journal entry (generated), `server/test/migrations.ts`, `server/test/checklist-helpers.ts`
- Test: `server/test/templates.test.ts`, `server/test/checklist-migration.test.ts`

**Interfaces:**
- Consumes: Task 2 (`DaySchedule`, `DAY_SCHEDULE_KINDS`, `activeFromOnCreate`, `activeFromOnSwitchOn`), Task 3's column helpers, Phase 1's `inList`, `createdAt`, `HttpError`, `ReorderBody`, `DayItemText` (export it from checklist's shared schemas if Phase 1 kept it private).
- Tables, in `server/src/modules/checklist/schema.ts`:
  - `checklistTemplates` (`checklist_templates`): `id` uuid pk random; `name` text not null; `schedule` `jsonb().$type<DaySchedule>()` not null with check `checklist_templates_schedule_kind`: `schedule->>'kind' in (DAY_SCHEDULE_KINDS)`; `activeFrom()`; `archivedAt()`; `createdAt()`.
  - `checklistTemplateItems` (`checklist_template_items`): `id`; `templateId` not null → `checklist_templates.id`; `text` not null; `position` integer not null; `activeFrom().notNull()`; `archivedAt()`; `createdAt()`; index `checklist_template_items_template` on `template_id`.
  - `dayItems` gains `templateItemId` (`template_item_id`, nullable → `checklist_template_items.id`) and `droppedAt()`; unique index `day_items_template_item_day` on `(template_item_id, created_for)`; check `day_items_dropped_from_template`: `dropped_at is null or template_item_id is not null`. `day_notes` is unchanged (D9).
- Shared (`shared/src/modules/checklist/`):

```ts
export const TemplateName = z.string().trim().min(1).max(60);
export const TemplateCreate = z.strictObject({ name: TemplateName, schedule: DaySchedule, items: z.array(DayItemText) });
export const TemplatePatch = z.strictObject({ name: TemplateName, schedule: DaySchedule, on: z.boolean(), archived: z.boolean() }).partial();
export const TemplateItemCreate = z.strictObject({ text: DayItemText });
export const TemplateItemPatch = z.strictObject({ text: DayItemText, archived: z.boolean() }).partial();
export const TemplatesQuery = z.object({ all: z.literal('1').optional() });
export type TemplateView = {
  id: string; name: string; schedule: DaySchedule;
  on: boolean; // activeFrom !== null
  activeFrom: string | null; // later than today right after switching on
  archived: boolean;
  itemCount: number; // items not archived
};
export type TemplateItemView = { id: string; text: string; activeFrom: string; archived: boolean };
export type TemplateDetailView = TemplateView & { items: TemplateItemView[] }; // active by position, then archived by position
```
- Service, `server/src/modules/checklist/templates.ts` (`today` is `clock.today()`):

```ts
export function listTemplates(db: Db, all: boolean): Promise<TemplateView[]>; // oldest first (created_at, id)
export function getTemplate(db: Db, id: string): Promise<TemplateDetailView>; // 404 not_found
export function createTemplate(db: Db, today: string, body: TemplateCreate): Promise<TemplateDetailView>;
export function patchTemplate(db: Db, today: string, id: string, patch: TemplatePatch): Promise<TemplateDetailView>;
export function addTemplateItem(db: Db, today: string, templateId: string, body: TemplateItemCreate): Promise<TemplateItemView>;
export function patchTemplateItem(db: Db, today: string, id: string, patch: TemplateItemPatch): Promise<TemplateItemView>;
export function reorderTemplateItems(db: Db, templateId: string, ids: string[]): Promise<void>;
```
  Rules (D2, D6): create → template and items `activeFrom = activeFromOnCreate('day', today)`, items at positions 0…n−1. `on: false` → `activeFrom = null`; `on: true` on a switched-off template → `activeFromOnSwitchOn('day', today)`, on one already on → unchanged. A `schedule` change on a switched-on template → `activeFrom = max(activeFrom, tomorrow)`; a name change moves nothing. `archived: true` sets `archived_at = now()` and keeps `activeFrom`; `archived: false` clears it and, when on, applies the same `max(activeFrom, tomorrow)`. An archived template answers 409 `template_archived` to any patch that doesn't set `archived: false`, and to adding an item or patching one of its items. An added item goes last with `activeFrom = tomorrow`; restoring an item (`archived: false`) moves it last with `activeFrom = max(its activeFrom, tomorrow)`; a text change moves nothing.
- Routes (`templateRoutes(deps): Router`, used by `checklistRouter` under `/api/checklist`): `GET /templates[?all=1]` → `TemplateView[]`; `POST /templates` → 201 `TemplateDetailView`; `GET|PATCH /templates/:id` → `TemplateDetailView`; `POST /templates/:id/items` → 201 `TemplateItemView`; `PATCH /template-items/:id` → `TemplateItemView`; `POST /templates/:id/reorder` (`ReorderBody`) → 204, or 400 `invalid_reorder` unless `ids` are exactly the template's items that aren't archived. Unknown ids answer 404 `not_found`, malformed ids 400 `validation`.
- `server/test/migrations.ts`, the migration test pattern for every later phase:

```ts
/** Drops and recreates the local database `name` (it must start with board_test; checked by db-guard). */
export function freshTestDatabase(name: string): Promise<{ db: Db; pool: Pool }>;
/** Applies the migrations up to and including `tag` from a temporary copy of server/drizzle whose journal ends there. */
export function migrateThrough(db: Db, tag: string): Promise<void>;
```
- `server/test/checklist-helpers.ts`: `MORNING: TemplateCreate = { name: 'Morning routine', schedule: { kind: 'daily' }, items: ['Stretch', 'Water the plants'] }`, `WEEKEND: TemplateCreate = { name: 'Weekend chores', schedule: { kind: 'weekends' }, items: ['Laundry'] }`, `addTemplate(agent, body = MORNING): Promise<TemplateDetailView>`, `itemsOn(agent, date): Promise<DayItemView[]>`, `storedRows(db, date)`: the raw `day_items` rows of that date, dropped ones included.

- [ ] **Step 1: Write failing tests.**
  - `templates.test.ts`:
    - `it('creates a template that is on from today, with its items in order')`: `MORNING` → 201 `{ name: 'Morning routine', schedule: { kind: 'daily' }, on: true, activeFrom: '2026-12-08', archived: false, itemCount: 2, items: [{ text: 'Stretch', activeFrom: '2026-12-08', archived: false }, { text: 'Water the plants', … }] }`.
    - `it('rejects a bad name, schedule or item')`: name `''` and 61 characters, `{ kind: 'days', days: [] }`, an item `''` and 201 characters, an unknown key → 400 `validation`.
    - `it('lists templates oldest first and hides archived ones unless all=1')`.
    - `it('switches off to activeFrom null and on again from tomorrow, keeping the start when already on')`: off → `{ on: false, activeFrom: null }`; on → `'2026-12-09'`; clock advanced a day, on again → still `'2026-12-09'`.
    - `it('moves the start to tomorrow when the schedule changes, not when the name does')`.
    - `it('archives keeping the switch, and a restored template that was on starts tomorrow at the earliest')`.
    - `it('refuses changes to an archived template except restoring it')`: PATCH name, POST item, PATCH one of its items → 409 `template_archived`; `{ archived: false, name: 'Mornings' }` → 200.
    - `it('adds an item last, starting tomorrow')`; `it('archives an item, lists it after the active ones, and restores it last, starting tomorrow')`.
    - `it('reorders the active items and refuses a list that misses, repeats or adds one')`.
    - `it('answers 404 for an unknown template or item and 400 for a malformed id')`.
  - `checklist-migration.test.ts` (D9), on `freshTestDatabase('board_test_migration')`: `migrateThrough(db, '0002_crypto_wallets')`, insert with raw SQL a `day_items` row per state (open on Dec 6, done on Dec 7, open on Dec 8) and a `day_notes` row `'Çay, şəkər\nCall Elvin'`, then `runMigrations(db)`: `it('keeps every day item as a one-off and every note as it was')` (same ids, texts, dates, positions and completion; `template_item_id` and `dropped_at` null; the note body byte for byte); `it('adds the template tables empty')`. Close the pool in `afterAll`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: Generate the migration.** `npm run db:generate -w server -- --name=checklist_templates` writes `server/drizzle/0003_checklist_templates.sql`: the two `CREATE TABLE`s, two `ADD COLUMN`s on `day_items`, the foreign keys, the unique index, the index and the checks; no `UPDATE`, no `'wallet'`.
- [ ] **Step 6: Verify and commit** `Add checklist templates and their items with an on/off start, archiving and reordering under /api/checklist/templates, linking day items to template items in an additive migration`

---

### Task 5: Day lists from templates: ensure, previews, dropped to-dos and the midnight job

**Files:**
- Create: `server/src/modules/checklist/{lists,jobs}.ts`, `server/test/day-lists.test.ts`, `server/test/checklist-jobs.test.ts`
- Modify: `server/src/modules/checklist/{service,dayview,routes,templates,index}.ts`, `shared/src/modules/checklist/types.ts`, `server/test/{days,dayview}.test.ts`, `server/test/checklist-helpers.ts`, every web file and fixture that builds a `DayItemView` (add `dayItem(overrides: Partial<DayItemView> & { text: string }): DayItemView`, defaults `done: false`, `carriedFrom: null`, `templateItemId: null`, `preview: false` and a fresh `id`, to the checklist module's test fixtures)

**Interfaces:**
- Consumes: Task 3's `ensurePeriod`, `PeriodListStore`, `ListCandidate`; Task 4's tables and service; Phase 1's `dayFor`, `JobSpec`.
- `DayItemView` gains two fields (Phase 1's `TodayTile.items: DayItemView[]` keeps its shape):

```ts
export type DayItemView = {
  id: string; // a preview item's id is `preview:<templateItemId>`, never a day item id
  text: string;
  done: boolean;
  carriedFrom: string | null;
  /** The template item this row was copied from; null for a one-off to-do. */
  templateItemId: string | null;
  /** Not stored yet: a future day's item computed from the templates (D1). */
  preview: boolean;
};
```
- `server/src/modules/checklist/lists.ts`:

```ts
export type DayCandidate = ListCandidate & { text: string };
/** candidates: items and templates not archived, ordered by template (created_at, id) then item (position, id);
 * activeFrom null when the template is off, else the later of template and item. insertMissing: positions after
 * the day's highest (dropped rows included), ON CONFLICT (template_item_id, created_for) DO NOTHING. */
export function checklistStore(db: Db): PeriodListStore<DayCandidate>;
export function ensureDay(db: Db, date: string, today: string, mode: EnsureMode): Promise<EnsureResult<DayCandidate>>;
```
- `service.ts`:
  - `dayFor(db, date, today)`: `ensureDay(…, 'read')`; the stored rows that aren't dropped, through `dayView`, read in `position, created_at, id` order; on a future date, then a preview item for each due candidate with no row on that date (dropped ones included), in candidate order.
  - `addOneOff(db: Db, date: string, today: string, text: string): Promise<DayItemView>`: `ensureDay(…, 'act')`, then the to-do last.
  - `patchDayItem(db: Db, id: string, patch: DayItemPatch, today: string): Promise<DayItemView>` and `removeDayItem(db: Db, id: string): Promise<void>`: a dropped row answers 404 `not_found`; removing a template row sets `dropped_at = now()`, removing a one-off deletes it (D3).
  - `storedTemplateRow(db: Db, date: string, today: string, templateItemId: string): Promise<string>`: `ensureDay(…, 'act')`, then the id of the day's row for that template item that isn't dropped; 404 `not_found` when there is none.
- `dayView(items, date, today)`: `DayItem` gains `templateItemId`; only one-offs (`templateItemId === null`) carry to later days.
- Routes (Phase 1's paths keep their bodies): `GET /days/:date` → `dayFor`; `POST /days/:date/items` → `addOneOff`; `PATCH|DELETE /day-items/:id` → `patchDayItem`, `removeDayItem`; `POST /days/:date/reorder` takes exactly the date's rows that aren't dropped, template ones included (D5). New: `PATCH /days/:date/template-items/:templateItemId` (`DayItemPatch`; `on` defaults to `:date`) → `DayItemView`, and `DELETE /days/:date/template-items/:templateItemId` → 204, both through `storedTemplateRow` (this is how the web acts on a preview, D1).
- Templates service (D2): every write first runs `ensureDay(db, today, today, 'read')`; `createTemplate` runs it again after the insert, which is how a new template joins today when its schedule matches.
- `jobs.ts`: `CHECKLIST_JOBS: readonly JobSpec[] = [{ name: 'ensure today', cron: '5 0 * * *', run, atStart }]`, both `ensureDay(deps.db, today, today, 'read')` with `today = deps.clock.today()`; `checklistModule` gains `jobs: CHECKLIST_JOBS`.
- Web: only the type change and the fixtures here; preview rows get their behaviour in Task 10.

- [ ] **Step 1: Write failing tests** in `day-lists.test.ts` (Dec 8 is a Tuesday, Dec 12 a Saturday):
  - `it('fills today from every switched-on template whose schedule matches, once')`: `MORNING` and `WEEKEND`; two GETs of Dec 8 → `['Stretch', 'Water the plants']` with the same ids, `templateItemId` set, `preview: false`; two stored rows.
  - `it('joins today’s list when a template is created, if its schedule matches today')`: `MORNING` in, `WEEKEND` not.
  - `it('previews a future day without storing it')`: Dec 12 → `['Stretch', 'Water the plants', 'Laundry']`, all `preview: true`, ids `preview:<templateItemId>`; no stored rows for Dec 12.
  - `it('stores a future day when a to-do is added to it, template items first')`: POST `Call Elvin` to Dec 12 → `['Stretch', 'Water the plants', 'Laundry', 'Call Elvin']`, none a preview.
  - `it('ticks and removes preview items through their template item, storing the day')`: PATCH Laundry on Dec 12 `{ done: true }` → 200 `{ text: 'Laundry', done: true, preview: false }`; DELETE Stretch on Dec 12 → 204; Dec 12 → `['Water the plants', 'Laundry']`, Laundry done.
  - `it('answers 404 for a template item not planned on that day')` (Review Focus 4): Laundry on Wednesday Dec 9; Stretch on Dec 12 after `MORNING` is switched off; an unknown uuid; 400 for a malformed one.
  - `it('drops a template to-do instead of deleting it, so it never comes back')`: DELETE `/day-items/<Stretch on Dec 8>` → 204; two GETs and a job run → no Stretch; the row has `dropped_at`; PATCH and DELETE on it → 404.
  - `it('deletes a one-off to-do outright, as before')`.
  - `it('carries an unfinished one-off to the next day but leaves template to-dos on their day')`: Dec 8 has `MORNING` and `Renew domain`; advance to Dec 9 → `Renew domain` (`carriedFrom: '2026-12-08'`), then Dec 9's own `Stretch` and `Water the plants` (new ids).
  - `it('never fills a past day, even one that was never read')`: `MORNING` on Dec 8, advance to Dec 10 → Dec 9 is `[]`.
  - `it('keeps today’s list when its template changes the same day')` (Review Focus 2): after renaming Stretch to `Stretch 10 min` and adding `Read`, Dec 8 is unchanged (same ids and texts) and Dec 9 previews `['Stretch 10 min', 'Water the plants', 'Read']`; after a schedule change to weekdays, switching off, on again and archiving, Dec 8 is still unchanged; Dec 9 previews nothing while off or archived.
  - `it('starts a template switched on today from tomorrow')`: `WEEKEND` switched off, made daily, switched on → `activeFrom: '2026-12-09'`; Dec 8 has no Laundry, Dec 9 previews it.
  - `it('stores each template item once when ensures run together')` (Review Focus 3): `Promise.all` of three GETs of Dec 8, `GET /api/home?currency=USD` and the job's `run` → two stored rows.
  - `it('leaves out archived items and archived templates')`.
  - `it('reorders the day’s own to-dos, template ones included, and refuses a dropped one')`.
  - `checklist-jobs.test.ts`: `it('registers ensure today at 00:05 in the time zone')` (a recording `schedule` through `startModuleJobs(moduleDepsOf(deps, testModules()), { timezone: 'Asia/Baku', schedule })` sees `'5 0 * * *'` with `{ timezone: 'Asia/Baku' }`); `it('stores the new day’s list when it runs and at start, once')` (`MORNING` on Dec 8, advance to Dec 9, `run` then `atStart` → two rows for Dec 9).
  - `dayview.test.ts`: `it('does not carry a template to-do to the next day')`.
- [ ] **Steps 2–4** (existing `days.test.ts` cases change only where the answer gains the two fields).
- [ ] **Step 5: Verify and commit** `Fill each day from the switched-on templates once, on reading today and by a job just after midnight, preview future days until acted on, and drop removed template to-dos so they never return`

---

### Task 6: Fill from template

**Files:**
- Create: `server/src/modules/checklist/fill.ts`, `server/test/fill.test.ts`
- Modify: `server/src/modules/checklist/routes.ts`, `shared/src/modules/checklist/{schemas,types}.ts`

**Interfaces:**
- Consumes: Task 5's `ensureDay`, `dayFor`.
- Produces: `FillBody = z.strictObject({ templateId: Uuid })`; `type FillResult = { added: number; day: DayView }`; `fillFromTemplate(db: Db, date: string, today: string, templateId: string): Promise<number>`; route `POST /days/:date/fill` → 200 `FillResult` (`day` is `dayFor` after the fill).
- Rules (D4): 400 `day_in_past` when `date < today`; 404 `not_found` for an unknown template; 409 `template_archived` for an archived one. Then `ensureDay(…, 'act')`; then every item of the template that isn't archived, in its order, whatever the template's schedule, switch or the items' `activeFrom`: inserted last, or, when the day has its row dropped, brought back (`dropped_at = null`, old position); rows already present are skipped. `added` counts inserted and brought-back rows.

- [ ] **Step 1: Write failing tests** in `fill.test.ts`:
  - `it('adds every item of a template to today, even when it is off and its schedule doesn’t match')`: `WEEKEND` switched off, filled on Tuesday Dec 8 → `{ added: 1 }`, `Laundry` last.
  - `it('skips items already on the day and brings back dropped ones in their place')`: `MORNING` on Dec 8, drop Stretch, fill → `{ added: 1 }`, Stretch back first with its old id, no duplicates.
  - `it('leaves out archived items')`.
  - `it('stores a future day first, then fills it')`: `MORNING` on, fill `WEEKEND` on Wednesday Dec 9 → `['Stretch', 'Water the plants', 'Laundry']`, none a preview.
  - `it('refuses a past day, an archived template and an unknown one')` → 400 `day_in_past`, 409 `template_archived`, 404 `not_found`; a malformed body → 400 `validation`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: Verify and commit** `Let any day from today on be filled from a template, skipping items already there and bringing back dropped ones`

---

### Task 7: Notes as markdown: plain text for Home, and the checklist tiles on the new model

**Files:**
- Create: `shared/src/notes.ts`, `shared/test/notes.test.ts`
- Modify: `shared/src/index.ts`, `shared/src/modules/checklist/schemas.ts` (`NoteBody` moves out), `server/src/modules/checklist/tiles.ts` (and wherever Phase 1 defined `noteExcerpt`: `grep -rn 'function noteExcerpt' server/src`), `server/test/home.test.ts`
- Delete: Phase 1's server `noteExcerpt` and `server/test/note-excerpt.test.ts` (its cases move to `notes.test.ts`)

**Interfaces:**
- Produces, in `shared/src/notes.ts` (still exported from `@board/shared` under the same names):

```ts
export const NOTE_MAX_LENGTH = 5000;
export const NoteBody = z.object({ body: z.string().max(NOTE_MAX_LENGTH) });
export type NoteBody = z.infer<typeof NoteBody>;
/** The note's non-empty lines as plain text: heading, list, task and quote markers, emphasis and code marks, link
 * targets and HTML tags removed; fence and rule lines dropped; backslash escapes undone. */
export function noteLines(markdown: string): string[];
/** Phase 1's rule on noteLines: the first three lines joined with \n, cut to 160 characters at the last space with …;
 * `more` when anything was left out. */
export function noteExcerpt(markdown: string): { excerpt: string; more: boolean };
```
- `noteLines` strips single `*` and `_` only when they wrap text at word edges, so `snake_case` and `2*3*4` stay.
- The note tile's provider uses `noteExcerpt` from `@board/shared`. The greeting and today providers need no change: `dayFor` now ensures today (Task 5).

- [ ] **Step 1: Write failing tests.**
  - `notes.test.ts`: Phase 1's excerpt cases; and `noteLines`:
    - `it('keeps a plain note as it was')` (Review Focus 1): `'Çay, şəkər, ğ, ı, ü\nCall Elvin'` → `['Çay, şəkər, ğ, ı, ü', 'Call Elvin']`.
    - `it('reads markdown as plain text')`: `'# Plan\n\n- [x] **Call** Elvin\n> Rent goes up in [January](https://bank.az)\n'` → `['Plan', 'Call Elvin', 'Rent goes up in January']`; `'1. ~~Old~~ new\n* `code` here\n---\n![receipt](r.png) and <https://x.az>'` → `['Old new', 'code here', 'receipt and https://x.az']`; `'```js\nconst a = 1;\n```'` → `['const a = 1;']`; `'Hi <b>there</b>'` → `['Hi there']`; `'*one* and _two_ and \\*three\\*'` → `['one and two and *three*']`.
    - `it('leaves underscores and stars inside words alone')`: `'snake_case_name and 2*3*4'` unchanged.
    - `it('gives no lines for a blank note')`: `'   \n\n'` → `[]`.
  - `home.test.ts`: `it('shows a switched-on template’s items on the Today tile and counts them in the greeting without Checklist being opened')` (`MORNING` created, then only `GET /api/home?currency=USD`: greeting `{ open: 2, total: 2 }`, the today tile lists Stretch and Water the plants); `it('gives today’s note on its tile as plain text')` (`'**Buy** milk\n- Call [Elvin](https://x.az)'` → `{ excerpt: 'Buy milk\nCall Elvin', more: false }`).
- [ ] **Steps 2–4.**
- [ ] **Step 5: Verify and commit** `Read notes as markdown on Home’s note tile, keeping plain notes as they were, and fill the greeting and today tiles from templates`

---

### Task 8: The markdown renderer and the note editor

**Files:**
- Create: `web/src/components/{Markdown,NoteEditor}.tsx`, `web/src/components/{Markdown,NoteEditor}.test.tsx`
- Modify: `web/package.json`, `package-lock.json`, `web/src/modules/checklist/ChecklistPage.tsx` and its test, the file holding Phase 1's `NoteField` (`grep -rln 'export function NoteField' web/src/modules/checklist`), `web/e2e/board.spec.ts` (Phase 1's note steps)
- Delete: `NoteField` and its tests (they move to `NoteEditor.test.tsx`)

**Renderer decision (D8):** `react-markdown` renders to React elements (no `dangerouslySetInnerHTML`), is safe by default (its `defaultUrlTransform` clears dangerous URLs such as `javascript:`), and `skipHtml` drops raw HTML outright. `remark-gfm` makes bare addresses links (likely in old plain notes) and adds strikethrough, task lists and tables; `remark-breaks` keeps single line breaks, which plain notes rely on. Install: `npm install -w web react-markdown@^10.1.0 remark-gfm@^4.0.1 remark-breaks@^4.0.0`.

**Interfaces:**
- Produces:

```ts
// web/src/components/Markdown.tsx
/** Renders a note: remarkPlugins [remarkGfm, remarkBreaks], skipHtml, the default URL transform. */
export function Markdown({ source, className }: { source: string; className?: string }): ReactNode;
// web/src/components/NoteEditor.tsx
export const NOTE_SAVE_DELAY_MS = 600;
export type NoteEditorProps = {
  /** The stored note. The editor starts from it and ignores later changes: key it by the day or month. */
  saved: string;
  /** Called with the body once typing has paused for NOTE_SAVE_DELAY_MS, and on unmount while a save waits.
   * The latest callback is used, so an inline function is fine. */
  onSave(body: string): void;
  /** The textarea's accessible name. */
  label?: string; // 'Note'
  placeholder?: string; // 'Anything to remember'
};
export function NoteEditor(props: NoteEditorProps): ReactNode;
```
- Markdown components: `a` opens in a new tab (`target="_blank" rel="noopener noreferrer"`, teal underline); `img` becomes such a link labelled with its alt text, or `Image`; headings drop two levels (`h1`→`h3`, `h2`→`h4`, `h3`→`h5`, `h4`–`h6`→`h6`), styled 17 px / 700; a table sits in an `overflow-x-auto` wrapper; `pre` scrolls sideways; the root has `[overflow-wrap:anywhere]`; lists keep their markers; no element gets a grey shadow.
- NoteEditor: a `role="tablist"` pill (white track, chosen tab `bg-ink text-white`, as Phase 1's Expenses tabs) labelled `Note view`, with tabs `Write` and `Preview`; it opens on `Preview` when `saved` isn't empty, else on `Write`. Write is the Phase 1 textarea (label from `label`, `maxLength` `NOTE_MAX_LENGTH`, `field-sizing-content`); Preview renders `Markdown`, or `Nothing to preview yet.` for an empty body. Switching keeps what was typed; choosing Write focuses the textarea.
- Checklist: the Note tile renders `<NoteEditor key={date} saved={day.note} onSave={(body) => saveNote.mutate(body, { onError: () => toast('Couldn’t save the note. Try again.') })} />`.

- [ ] **Step 1: Write failing tests.**
  - `Markdown.test.tsx`:
    - `it('renders emphasis, lists and links, and opens links in a new tab')`: `'**Buy** milk\n\n- one\n- two\n\n[site](https://example.com)'` → `strong` `Buy`, two list items, link `site` with `href` `https://example.com`, `target` `_blank`, `rel` `noopener noreferrer`.
    - `it('keeps a plain note’s single line breaks')` (Review Focus 1): `'Çay, şəkər\nCall Elvin'` → one paragraph holding one `br` and both lines.
    - `it('shows no raw HTML')` (Review Focus 5): `'<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\nHi <b>there</b>'` → no `script`, `img`, `b` or `[onerror]` element; the text `there` shows.
    - `it('never keeps a javascript: link target')`: `'[x](javascript:alert(1))'` → no element whose `href` starts with `javascript:`.
    - `it('turns a bare address into a link')`: `'See https://example.com'`.
    - `it('shows an image as a link with its alt text and loads nothing')`: `'![receipt](https://example.com/r.png)'` → no `img`; link `receipt`.
    - `it('lowers headings below the page’s own')`: `'# Plan'` → an `h3` `Plan`, no `h1`.
  - `NoteEditor.test.tsx`: `it('opens on Write for an empty note and on Preview for a saved one')`; `it('saves once typing pauses for 600 ms, and on leaving with a save waiting')` (fake timers; Phase 1's NoteField cases); `it('shows the rendered note under Preview, or Nothing to preview yet.')`; `it('keeps what was typed when switching to Preview and back')`.
  - `ChecklistPage.test.tsx`: `it('shows the day’s saved note rendered, and saves an edit under Write')`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: e2e.** In `board.spec.ts`, steps that read or focus `Note` on a day that already has a note click the `Write` tab first; the first note on a fresh day needs no change.
- [ ] **Step 6: Verify and commit** `Render day notes as safe markdown with a Write and Preview editor, keeping single line breaks so plain notes read as before`

---

### Task 9: The Templates pages

**Files:**
- Create: `web/src/components/{Switch,ReorderList}.tsx`, `web/src/lib/schedule.ts`, `web/src/lib/schedule.test.ts`, `web/src/modules/checklist/templates/{TemplatesPage,TemplatePage,TemplateSheet,DaySchedulePicker,hooks}.tsx|ts`, their tests `templates/{TemplatesPage,TemplatePage}.test.tsx`
- Modify: `web/src/modules/checklist/index.tsx` (routes), `web/src/modules/checklist/ChecklistPage.tsx` (its reorder code moves into `ReorderList`), `web/src/components/components.test.tsx`
- Test: the files above; the Checklist page's own reorder tests keep passing unchanged through `ReorderList`

**Interfaces:**
- Consumes: Task 4's API and views; Task 2's `DaySchedule`, `WEEKDAYS`; Phase 1's `TileFrame`, `BottomSheet`, `TextField`, `SelectField`, `Field`, `SubmitButton`, `PRIMARY_BUTTON_CLASS`, `SECONDARY_BUTTON_CLASS`, `ArchivedGroup`, `useFormErrors`, `useToast`, `useToday`, `formatDay`, `LoadError`, `SkeletonRows`.
- Components:

```ts
// web/src/components/Switch.tsx: a native checkbox with role="switch" and the track Phase 1 restyled in the bill sheet.
export function Switch(props: { label: string; hint?: ReactNode; checked: boolean; onChange(next: boolean): void; disabled?: boolean }): ReactNode;
// web/src/components/ReorderList.tsx: the drag handle, Move up/Move down group and pending order moved from the Checklist page.
export type ReorderListProps<T> = {
  items: readonly T[];
  idOf(item: T): string;
  /** Names the row's Move up / Move down group. */
  labelOf(item: T): string;
  /** Saves a new order. The list shows it at once and until this settles; the caller reports a failure. */
  onReorder(ids: string[]): Promise<unknown>;
  renderRow(item: T): ReactNode;
};
export function ReorderList<T>(props: ReorderListProps<T>): ReactNode;
// web/src/lib/schedule.ts
export const WEEKDAY_SHORT: readonly string[]; // ['Mon', …, 'Sun'], index = weekday − 1
export function ordinal(n: number): string; // 1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 31st
export function scheduleLabel(schedule: ListSchedule): string;
export function startsLabel(activeFrom: string | null, today: string): string | null;
```
  `scheduleLabel`: `Every day`, `Weekdays`, `Weekends`, `Mon, Wed, Fri`, `Monthly on the 31st`, `Yearly on Mar 15`. `startsLabel`: null when `activeFrom` is null or not after today, `Starts tomorrow`, else `Starts Dec 14` (`formatDay`).
- Hooks (`templates/hooks.ts`): `checklistKeys = { templates: (all: boolean) => ['templates', all ? 'all' : 'active'] as const, template: (id: string) => ['template', id] as const }`; `useTemplates(all = false)`, `useTemplate(id)`, `useCreateTemplate()`, `usePatchTemplate(id)`, `useAddTemplateItem(id)`, `usePatchTemplateItem(templateId)`, `useReorderTemplate(id)`. Every write invalidates `['templates']`, `['template', id]`, `['day']` and `['home']` (a new template can join today, D2).
- Routes in the checklist `WebModule`: `/checklist/templates` → `TemplatesPage`, `/checklist/templates/:id` → `TemplatePage`.
- TemplatesPage: back link `Checklist`; h1 `Templates`; `Add template` (primary pill) opens `TemplateSheet`; a butter tile listing templates, each a link to its page with the name (truncated), `Every day · 2 items` (`1 item`), and a tag `Off` or `startsLabel`; empty `No templates yet. Add one for the things you do on a schedule.`; `ArchivedGroup` with archived templates, each with `Restore` (`aria-label` `Restore <name>`) → PATCH `{ archived: false }`, toast `Template restored`.
- TemplateSheet: create mode titled `Add template` with `Name`, `Repeats` (`DaySchedulePicker`) and `Items` (a textarea, hint `One per line.`; blank lines dropped, each line trimmed), submit `Add template` / `Adding template…`, toast `Template added`; edit mode titled `Edit template` with Name and Repeats, submit `Save` / `Saving…`, toast `Template saved`. An `items.N` issue shows `Keep each item to 200 characters.` under Items.
- DaySchedulePicker `({ value, onChange, error }: { value: DaySchedule; onChange(next: DaySchedule): void; error?: string })`: `SelectField` `Repeats` with `Every day`, `Weekdays`, `Weekends`, `Chosen days`; Chosen days shows a group `Days` of seven 44 px toggle buttons `Mon`…`Sun` (`aria-pressed`, `aria-label` the full day name), starting with today's weekday picked, always sent in ascending order; the server's `Pick at least one day.` shows under it.
- TemplatePage (`TemplateDetailView`): back link `Templates`; h1 the name; the schedule label; `Edit` pill (TemplateSheet in edit mode); `Switch` labelled `Fills Checklist` with hint `Adds its items to each day it repeats on.` (on and started), the `startsLabel` with a full stop (on, not started), or `Switch on to start from tomorrow.` (off); toasts `Template switched on. Starts tomorrow.` and `Template switched off.`. Items in a butter tile through `ReorderList` (saving with `POST /templates/:id/reorder`), each row the text, its `startsLabel` as a tag, and an archive button (`aria-label` `Archive <text>`, toast `Item archived`); below them an `Add an item` field (as Add a to-do) with the hint `New items start tomorrow. Use Fill from template on Checklist to add them today.`; empty `No items yet. Add the first one.`; `ArchivedGroup` of archived items with `Restore` (toast `Item restored`). Last, `Archive template` (secondary pill) → toast `Template archived`, back to Templates. An archived template shows `This template is archived.`, its items read-only and `Restore template` (primary). A 404 shows `Template not found.` with a link `Templates`; other errors `LoadError` `Couldn’t load this template.`.

- [ ] **Step 1: Write failing tests.**
  - `schedule.test.ts`: each `scheduleLabel` above; `ordinal` for 1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31; `startsLabel` null, `Starts tomorrow`, `Starts Dec 14`.
  - `components.test.tsx`: `it('is a switch named by its label and described by its hint, and reports the new state')`; for `ReorderList` with three rows: `it('saves the order after Move down and shows it at once')`, `it('disables Move up on the first row and Move down on the last')`, `it('shows the items’ own order again when saving fails')` (`onReorder` rejects, the items prop unchanged).
  - `TemplatesPage.test.tsx`: `it('lists templates with their schedule, item count and state')` (`Morning routine` `Every day · 2 items`; `Weekend chores` `Weekends · 1 item` `Off`; `Reading` `Mon, Wed, Fri · 3 items` `Starts tomorrow`); `it('shows what to do when there are no templates')`; `it('adds a template with its schedule and one item per line')` (POST `/api/checklist/templates` body `{ name: 'Morning routine', schedule: { kind: 'days', days: [1, 3, 5] }, items: ['Stretch', 'Water the plants'] }` from a textarea with a blank line; toast `Template added`); `it('shows Pick at least one day. when no day is chosen')`; `it('restores an archived template from Archived')`.
  - `TemplatePage.test.tsx`: `it('shows the name, schedule, switch and items')`; `it('switches off and on, saying when it starts')`; `it('adds an item last, tagged Starts tomorrow')`; `it('archives an item and restores it from Archived')`; `it('moves an item down and saves the order')`; `it('edits the name and schedule in Edit template')`; `it('archives the template and goes back to Templates')`; `it('shows an archived template read-only with Restore template')`; `it('says Template not found. for an unknown template')`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: Verify and commit** `Add the Templates pages: list, add, edit, switch on and off, reorder, archive and restore templates and their items`

---

### Task 10: The Checklist page: previews, acting on them, and Fill from template

**Files:**
- Create: `web/src/modules/checklist/FillSheet.tsx`
- Modify: `web/src/modules/checklist/{ChecklistPage.tsx,hooks.ts}` and the to-do parts file (`TodoRow`, `AddTodo`), `web/src/modules/checklist/tiles/TodayTile.tsx` only if `useToggleDayItem`'s new argument reaches it
- Test: `web/src/modules/checklist/ChecklistPage.test.tsx`, `web/src/modules/checklist/FillSheet.test.tsx`

**Interfaces:**
- Consumes: Task 5's `DayItemView.preview` and `templateItemId` and the template-item routes; Task 6's `POST /days/:date/fill` and `FillResult`; Task 9's `ReorderList`, `useTemplates`, `scheduleLabel`.
- Hooks (`hooks.ts`): `useToggleDayItem(date)` now takes `{ item: DayItemView; done: boolean }` and calls `PATCH /api/checklist/days/<date>/template-items/<templateItemId>` for a preview, else `PATCH /api/checklist/day-items/<id>`, ticking at once in the cache either way; `useDeleteDayItem(date)` takes the item and calls `DELETE` on the same pair of paths, removing it from every loaded day at once (a 404 still counts as deleted for a stored item). After a preview act, success or failure, the day reloads (its preview items become stored rows with new ids). `useFillDay(date)`: `POST /api/checklist/days/<date>/fill` `{ templateId }` → puts `result.day` into `['day', date]` and invalidates `['home']`. `useReorderDay(date)` keeps carried rows first and preview rows last in its optimistic order.
- Day content, in order (D5): the hint; carried rows; the day's own stored rows through `ReorderList`; preview rows (`CheckRow` with the tag `Preview`, the delete button, no drag handle and no Move group) after the line `Preview: templates add these when the day starts.`, shown only when a preview row exists; `AddTodo`; `Fill from template` (secondary pill), only when `date >= today`.
- Hints: past and empty `Nothing was planned for this day.`; today and empty `No to-dos yet. Add the first one for today.`; future and empty `Nothing planned yet. Add a to-do or fill from a template.`.
- Header: a `Templates` pill link to `/checklist/templates` beside the h1.
- FillSheet `({ date, open, onClose }: { date: string; open: boolean; onClose(): void })`: titled `Fill from template`; one button per template that isn't archived: name, then `Every day · 2 items`, plus ` · Off` when switched off; a tap fills and closes with the toast `Filled from Morning routine.`, or `Nothing new to add from Morning routine.` when `added` is 0; a failure toasts `Couldn’t fill from the template. Try again.` and keeps the sheet open; empty `No templates yet.` with a link `Add a template` to `/checklist/templates`; loading `SkeletonRows`, error `LoadError` `Couldn’t load the templates.`.

- [ ] **Step 1: Write failing tests.**
  - `ChecklistPage.test.tsx`:
    - `it('shows a future day’s template to-dos as a preview after the day’s own ones, without drag handles')`.
    - `it('ticks a preview to-do through its template item and reloads the day')`: PATCH `/api/checklist/days/2026-12-12/template-items/<id>` `{ done: true }`, then a second `GET` of the day.
    - `it('removes a preview to-do with two taps through its template item')`.
    - `it('reloads the day and says so when a preview to-do is no longer planned')` (Review Focus 4): the PATCH answers 404 → toast `Couldn’t update the to-do. Try again.`, the day is asked for again and the row is gone.
    - `it('keeps carried to-dos on top and lets only the day’s own be moved')`.
    - `it('offers Fill from template from today on, and not on past days')`.
    - `it('links to Templates')`.
    - `it('says what to do on an empty future day')`.
  - `FillSheet.test.tsx`: `it('lists the templates with their schedule, size and switch')`; `it('fills from the chosen template and says how many came')` (both toasts); `it('keeps the sheet open and says so when filling fails')`; `it('points to the Templates page when there are none')`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: Verify and commit** `Show future days as previews of the templates that can be ticked or removed, add Fill from template from today on, and link the Checklist to Templates`

---

### Task 11: End to end, the phone pass and docs

**Files:**
- Create: `web/e2e/checklist-templates.spec.ts`
- Modify: `web/e2e/screenshots/**`, `CLAUDE.md`, `README.md`

- [ ] **Step 1: e2e** in `checklist-templates.spec.ts` (`resetDatabase` before all, `logIn`; dates relative to today in Baku; `expectPhoneLayout` on every page):
  - Checklist → `Templates` → `No templates yet. Add one for the things you do on a schedule.`.
  - `Add template`: `Morning routine`, `Every day`, items `Stretch` and `Water the plants` → `Template added`; the row reads `Every day · 2 items`. Screenshot `templates`.
  - Checklist today shows both to-dos. Delete `Stretch` with two taps; after a reload it stays gone.
  - `Fill from template` → `Morning routine` → `Filled from Morning routine.`; `Stretch` is back.
  - `Next day`: both tagged `Preview` under `Preview: templates add these when the day starts.`; tick `Water the plants`; after a reload it is ticked and no row says `Preview`.
  - The template page: add `Read 20 pages` (tagged `Starts tomorrow`), switch off (`Template switched off.`); today on Checklist is unchanged; the day after tomorrow reads `Nothing planned yet. Add a to-do or fill from a template.`. Screenshot `template`.
  - `Archive template` → Templates shows `Archived (1)`; restore it.
  - Today's note: write `**Buy** milk`, a new line, `Call Elvin`, a table of four columns and a 300-character address (Review Focus 5); `Preview` shows `Buy` bold on its own line before `Call Elvin`, the address as a link opening in a new tab, nothing overflowing; Home's note tile reads `Buy milk` then `Call Elvin`. Screenshot `checklist-note`.
- [ ] **Step 2: Screenshots.** Run `npm run e2e`; commit the new and changed screenshots.
- [ ] **Step 3: Look at it.** Compare the Checklist, Templates, template and note screenshots at 390 px with `visual-direction.html` and `dashboard.html`: butter and white tiles at 26 px radius, pills, type sizes, sentence case, no grey shadows, 44 px targets, nothing behind the nav or Add expense, focus rings visible, preview rows clearly quieter than stored ones (`text-ink/72` is the floor). Fix what differs.
- [ ] **Step 4: Docs.** `CLAUDE.md`: Architecture gains the list toolkit (`shared/src/{periods,schedules,notes}.ts`, `server/src/lists/ensure.ts`, `ensurePeriod` and `PeriodListStore`, the 00:05 ensure job, previews, dropped rows, `active_from` and archiving conventions, `Markdown` and `NoteEditor`) and the checklist's templates; Domain invariants gain "a list is stored, never rebuilt: template changes reach only periods not yet stored, past periods are never filled"; Migrations gain `server/test/migrations.ts`. `README.md`: the feature list names templates, Fill from template and markdown notes.
- [ ] **Step 5: Verify and commit** `Cover templates, previews, Fill from template and markdown notes end to end on a phone, refresh the screenshots, and document the list toolkit`

---

## Interfaces for later phases

Phase 3 (bill templates, stored month lists, month notes) and Phase 4 (goals) build on these exact names, together with Phase 1's module contract.

### Periods (`shared/src/periods.ts`, from `@board/shared`)

`type PeriodKind = 'day' | 'week' | 'month' | 'year'`; `PERIOD_KINDS`; `periodKey(kind, date)` → `'2026-12-11'`, `'2026-W50'` (ISO week, Monday start, week-numbering year), `'2026-12'`, `'2026'`; `periodStart(kind, key)`, `periodEnd(kind, key)` (inclusive ISO dates); `nextPeriod(kind, key)`, `previousPeriod(kind, key)`; `isPeriodKey(kind, key)`. Invalid keys throw `RangeError('Not a <kind> key: <key>')`. `isoWeekday(date)` (1 Monday … 7 Sunday) is in `shared/src/dates.ts`. Validate a route's period parameter with `isPeriodKey` (a month is also Phase 1's `Month` schema).

### Schedules and starts (`shared/src/schedules.ts`)

- Types and zod schemas of the same names: `DaySchedule` (`{ kind: 'daily' } | { kind: 'weekdays' } | { kind: 'weekends' } | { kind: 'days'; days: Weekday[] }`, days strictly ascending, at least one), `MonthSchedule` (`{ kind: 'monthly'; day: 1..31 } | { kind: 'yearly'; month: 1..12; day: 1..31 }`), `ListSchedule = DaySchedule | MonthSchedule`; `WEEKDAYS`, `Weekday`, `DAY_SCHEDULE_KINDS`, `MONTH_SCHEDULE_KINDS`, `type PeriodState = 'past' | 'current' | 'future'`.
- `scheduleKind(schedule)` → `'day' | 'month'` (yearly fills months: a yearly bill is due in its month).
- `occurrenceIn(schedule, key)` → the date in the period the schedule falls on, or null. Monthly day 31 in February → Feb 28 or 29; yearly Feb 29 → Feb 28 outside leap years. For a month list this is the bill's due date in that month; it replaces Phase 1's `occurrence(bill, month)`.
- `activeFromOnCreate(kind, today)` → start of the current period (`'month'`, Dec 11 → `2026-12-01`: a bill created mid-month joins this month). `activeFromOnSwitchOn(kind, today)` → start of the first period beginning tomorrow or later (`'month'`, Dec 11 → `2027-01-01`; Nov 30 → `2026-12-01`). `isActiveIn(activeFrom, kind, key)` → on and started by the period's first day. `periodState(kind, key, today)`.

### On/off, archiving and dropped columns (`server/src/db/columns.ts`)

- `activeFrom()` → nullable `date('active_from', { mode: 'string' })`: null is switched off; a date is on from that period start. Create sets `activeFromOnCreate`; switching on sets `activeFromOnSwitchOn` (already on: unchanged); switching off sets null and leaves stored lists alone.
- `archivedAt()` → nullable `archived_at timestamptz`. PATCH `{ archived: boolean }`; lists hide archived rows unless `?all=1`; archived things stop filling lists, keep their history and their switch; restoring something that was on moves `active_from` to `max(active_from, activeFromOnSwitchOn(kind, today))`. Writes to an archived parent answer 409 `<thing>_archived` except restoring it.
- `droppedAt()` → nullable `dropped_at timestamptz` on a list row: removing a templated row from one period sets it; it is never re-added by an ensure; reads leave it out; a row that is dropped answers 404 to further edits. One-off rows (no template link) are deleted instead.
- Edits apply to lists not yet stored: before any template write, ensure the current period (`mode 'read'`), so the current list is built from the template as it was; a schedule change moves `active_from` to `max(active_from, switch-on start)`; an item added to a template later starts at the switch-on start. Phase 3 applies the same rules to bills unless its design says otherwise (the design's "creating is not switching on" is `activeFromOnCreate`).

### Stored lists, ensure and previews (`server/src/lists/ensure.ts`)

```ts
type ListCandidate = { templateItemId: string; schedule: ListSchedule; activeFrom: string | null };
type PeriodListStore<C extends ListCandidate> = {
  kind: PeriodKind;
  candidates(): Promise<C[]>; // not archived, parents not archived, in list order; activeFrom null when off
  insertMissing(key: string, due: readonly C[]): Promise<number>; // ON CONFLICT DO NOTHING; returns rows stored
};
type EnsureMode = 'read' | 'act';
type EnsureResult<C> = { state: PeriodState; due: C[]; stored: number };
function dueCandidates<C extends ListCandidate>(candidates: readonly C[], kind: PeriodKind, key: string): C[];
function ensurePeriod<C extends ListCandidate>(store: PeriodListStore<C>, key: string, today: string, mode: EnsureMode): Promise<EnsureResult<C>>;
```
- Rules: a past period is never read or stored; the current period stores its missing due rows on every call; a future period is only previewed on `'read'` and stored on `'act'`. Idempotence comes from a unique index on (template item, period) in the module's row table, with dropped rows kept.
- The row table pattern (Checklist's `day_items`): the period key column, a nullable `template_item_id` FK (null for one-offs), the copied fields (text; for bills name, amount, currency, category, account and due date), `position`, `droppedAt()`, `createdAt()`, unique index `(template_item_id, <period column>)`. A list's rows are copies: later template edits never touch them.
- Reading a period: `ensurePeriod(store, key, today, 'read')`; stored rows that aren't dropped; for a future period, then one preview item per `due` candidate with no row (dropped included), marked `preview: true` with id `preview:<templateItemId>` (Checklist's `DayItemView`).
- Acting on a preview (store-on-act): the action's route names the period and the template item and calls `ensurePeriod(…, 'act')` before acting; Checklist uses `PATCH|DELETE /api/checklist/days/:date/template-items/:templateItemId`; a pay route keyed by (bill, month) does the same. Adding a one-off to a period and filling also call `'act'` first. A template item not due in that period answers 404 `not_found`.
- New templates join the current period: create with `activeFromOnCreate`, then `ensurePeriod(…, 'read')` for today's period.
- The job: `{ name: 'ensure today', cron: '5 0 * * *', run, atStart }` on Checklist (`CHECKLIST_JOBS`); a month list uses `{ name: 'ensure this month', cron: '5 0 1 * *', run, atStart }`, where `run` and `atStart` both ensure the period of `deps.clock.today()`. Reads ensure too, so `BOARD_JOBS=off` (e2e) still works.
- Checklist's reference implementation: `server/src/modules/checklist/lists.ts` (`DayCandidate`, `checklistStore(db)`, `ensureDay(db, date, today, mode)`), `service.ts` (`dayFor`, `addOneOff`, `storedTemplateRow`, `removeDayItem`), `fill.ts`, `jobs.ts`. Checklist's `public.ts` exports nothing new.

### Notes

- Shared (`shared/src/notes.ts`): `NOTE_MAX_LENGTH = 5000`, `NoteBody` (`{ body: string }`, at most 5000), `noteLines(markdown): string[]` (plain-text lines), `noteExcerpt(markdown): { excerpt: string; more: boolean }` (three lines, 160 characters).
- Storage and API pattern (Checklist's `day_notes`): a table keyed by the period (`date` pk, or `month` pk for a month note), `body text not null`, `updated_at`; `PUT /api/<module>/<period path>/:key/note` with `NoteBody` → 204; an empty body deletes the row; the period's GET returns `note: string` (`''` when none). Notes are markdown stored as typed; nothing is converted.
- Web (`web/src/components/`): `Markdown({ source, className? })` (react-markdown with remark-gfm and remark-breaks, raw HTML skipped, default URL transform, links and image links in a new tab with `rel="noopener noreferrer"`, headings two levels down, wide tables and code scroll inside); `NoteEditor({ saved, onSave, label = 'Note', placeholder })` with `Write` / `Preview` tabs, opening on Preview when a note exists, saving 600 ms after typing pauses (`NOTE_SAVE_DELAY_MS`) and on unmount; key it by the period. Show a note in a white `TileFrame` titled `Note`.

### Web toolkit

- `Switch({ label, hint?, checked, onChange, disabled? })` (`web/src/components/Switch.tsx`): the on/off control; the bill sheet's inline switch can move to it.
- `ReorderList<T>({ items, idOf, labelOf, onReorder, renderRow })` (`web/src/components/ReorderList.tsx`): drag handle plus a Move up / Move down group per row, the new order shown until `onReorder` settles, no motion under reduced motion. Used by the day list and template items; goals can use it.
- `web/src/lib/schedule.ts`: `scheduleLabel(schedule)` (`Every day`, `Weekdays`, `Weekends`, `Mon, Wed, Fri`, `Monthly on the 31st`, `Yearly on Mar 15`), `ordinal(n)`, `startsLabel(activeFrom, today)` (`Starts tomorrow`, `Starts Jan 1`, or null), `WEEKDAY_SHORT`.
- Preview rows: `CheckRow` with the tag `Preview` and a line above them saying what a preview is; no drag handle until stored.

### Migration pattern

1. Change the module's `schema.ts`; `npm run db:generate -w server -- --name=<module>_<change>` writes `server/drizzle/000N_<module>_<change>.sql`. After this phase the latest tag is `0003_checklist_templates`.
2. Data steps go either after a `--> statement-breakpoint` at the end of the generated file or in their own file from `npm run db:generate -w server -- --custom --name=<module>_<data>`. Every pending migration runs in one transaction, so a data step never uses an enum value added in the same batch, and nothing in a batch with `0002` uses `'wallet'`.
3. Test it in `server/test/<module>-migration.test.ts` with `server/test/migrations.ts`: `const { db, pool } = await freshTestDatabase('board_test_migration')`, `await migrateThrough(db, '0003_checklist_templates')`, insert old-shape rows with raw SQL, `await runMigrations(db)`, assert on the new tables, `pool.end()` in `afterAll`. The global test setup still migrates `board_test` from empty, which proves a fresh install.
