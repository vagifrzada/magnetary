# Board Playground, Phase 4: Goals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `goals` module: weekly, monthly and yearly goals on a new Goals page (the fourth nav entry), where the owner creates, edits, ticks, updates, reorders, moves to the next period, archives and restores them, plus the Goals tile on Home.

**Architecture:** One new module per side, following Phase 1's contract: `server/src/modules/goals/` (one `goals` table, routes under `/api/goals`, one tile provider), `shared/src/modules/goals/` (zod schemas, `GoalView`, the tile type, `goalPercent`), `web/src/modules/goals/` (nav entry, the `/goals` page, its sheets, the Home tile). A goal's period is its kind plus a key from Phase 2's `shared/src/periods.ts`. Goal numbers travel as decimal strings and are stored as integer hundredths, the way money is. Outside the module folders, only one registry line per side, the schema re-export, `TILE_IDS`, and the tests and docs that list the nav change.

**Tech Stack:** As in Phase 1: Express 5, Drizzle 0.45 on Postgres 17, zod 4, React 19, React Router 8, TanStack Query 5, Motion, Tailwind 4, Vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-11-board-playground-design.md`: "Goals module", "Home" (tile 5), "Navigation", "Visual design". `docs/superpowers/specs/2026-12-08-budget-tracker-design.md` covers everything the new design leaves unchanged. The contract is the section "Interfaces for later phases" in `docs/superpowers/plans/2026-12-11-board-playground-1-foundation.md`. Mockups: `.superpowers/brainstorm/89697-1797005179/content/dashboard.html` (the `.goals` tile: rows `This week 1 of 3` and `Save $10k 62%`, each with an 8 px ink bar on ink at 14 %) and `visual-direction.html` (option A).

**Execution:** strictly sequential on `feat/playground`, after Phases 1–3 have landed, with one fresh implementer per task, each starting from the previous task's commit.

## Global Constraints

- TypeScript in every package, single quotes, 120 columns (`.prettierrc.json`). No new dependency.
- Commits: one plain sentence saying what changed and why. No AI-attribution trailers of any kind (no `Co-Authored-By`, no "Generated with"). Never push. Never create or commit a `.env`. Stage only the files the task changed, by name, and never use `git add -A`, because other plan files may be untracked in the tree.
- Tests never call the network. Server tests build the app with `createApp(await testDeps(), testModules())`, and web tests use `mockApi`.
- Every task ends green: `npm run typecheck`, `npm test`, `npm run e2e` (chromium, chromium-reduced-motion, webkit), `npx tsx web/scripts/check-contrast.ts` and `npx tsx web/scripts/check-font.ts`, with nothing left listening on 4100, 4200 or 5273. Server tests need `npm run db:up`.
- No migration that can run in the same batch as `0002` may use the `'wallet'` enum value. Goals adds one migration, and it has no enum at all.
- CLAUDE.md's invariants hold. Goal numbers are not money but follow its rule: decimal strings over the API, integer hundredths in the database (`bigint`, `mode: 'number'`), converted with `toMinor`/`fromMinor`, never floats. Creates are idempotent with a client UUID; a known id with another body is 409 `id_conflict`.
- Module rules (Phase 1): goals touches its own three folders, plus one line in each registry, the schema re-export, `TILE_IDS`, and the tests and docs that list nav entries. It imports no other module and has no `public.ts`, because nothing calls it. The contract tests pass unchanged (one recorded exception, in Task 3).
- Periods come from Phase 2's `shared/src/periods.ts`: `PeriodKind`, `periodKey`, `periodStart`, `periodEnd`, `nextPeriod`, `previousPeriod` and `isPeriodKey`. This phase neither creates nor changes that file. Weeks are ISO weeks starting on Monday: `2026-W50` is Dec 7–13, 2026, and 2026 has a week 53 (Dec 28, 2026 – Jan 3, 2027).
- Archiving: a nullable `archived_at timestamptz`; `{ archived: boolean }` in the PATCH; lists leave archived goals out unless asked with `all=1`; the web shows them in `web/src/components/ArchivedGroup.tsx` with Restore. There is no other archiving code.
- Copy: sentence case, the typographic apostrophe ’, no all-caps. Each action keeps one name through its flow: `Add goal` → `Goal added`; `Edit goal` → `Save goal` → `Goal saved`; `Update progress` → `Progress updated`; `Move to next week` → `Moved to next week`; `Archive goal` → `Goal archived`; `Restore` → `Goal restored`. Empty states say what to do.
- Look: lilac `#C9BFFF` (`bg-lilac`) is the goals colour. The page's goal list and the Home tile are lilac tiles (`TileFrame` with `tone="lilac"`). Text on lilac is `text-ink` or `text-ink/72` only. Pomegranate text never sits on lilac (3.9:1), and no marks-only token is ever text (`lilac-deep` is a chart tone). Errors show in sheets (white) or toasts. Progress bars follow the mockup: 8 px, rounded, `bg-ink` on `bg-ink/14`. There are no new tokens, so the pairs in `check-contrast.ts` stay as Phase 1 set them. Tiles `rounded-[26px] p-3.5`, pills `rounded-full`, 44 px tap targets, and `num` (tabular figures) on every goal number and percent.
- Motion: checks draw (`CheckRow`), rows animate in and out, sheets slide up, and a progress bar eases to a new width only when it changes. Nothing animates on load. All of it is off under `prefers-reduced-motion`.

**Step conventions** (as in Phase 1): "Steps 2–4" means: run the task's new or changed tests and watch them fail for the stated reason; implement what the Interfaces block says; run them again and watch them pass. "Verify" is the full green line above. `TEST_TODAY` is `2026-12-08`, a Tuesday in `2026-W50`. Web tests fix "now" with `vi.useFakeTimers({ toFake: ['Date'] })` and `vi.setSystemTime(new Date('2026-12-08T09:00:00Z'))` unless a test says otherwise.

## Decisions this plan makes (gaps in the design)

1. **Numbers.** A target and a "so far" number are decimals with up to 2 places, from 0 to 999,999,999.99. A target is above 0, and so far may pass the target. Both are stored as integer hundredths. The web reads `2 500` and `1240,5` (a decimal comma, as money fields do) and refuses `2,500` rather than reading it as 2.5. Without a target a goal has no unit and its so far is 0.
2. **Units.** `$`, `€` and `£` go before the number (`$1,240.50 of $2,500`). Any other unit goes once at the end (`1 of 4 books`, `500 of 1,000 ₼`). A whole number shows no decimals (`2,500`); otherwise two decimals show (`1,240.50`).
3. **Reaching the target ticks the goal.** A progress update that takes so far from below the target to the target or above ticks the goal, unless the same request says `done`. Nothing else ticks or unticks a goal.
4. **Move to the next period** copies an unfinished, unarchived goal (title, target, unit, so far) to the end of the next week, month or year, undone. The original stays as history, tagged `Moved to next week`, and the copy is tagged `From last week`. A goal is copied at most once (`moved_from` is unique), and moving it again answers the same copy. A ticked goal is not moved (409 `goal_done`).
5. **The tile's "furthest along" goal** is the unfinished goal with a target that has the highest percent across the current week, month and year. Ties go to the week, then the month, then the year, then position.
6. **Address.** `/goals?tab=month|year&period=<key>`, where no `tab` means week. A missing or invalid tab or period means the current period. The `period` parameter is dropped when it is the current one.
7. **Where actions live.** Tapping a row's box ticks it. A 44 px pencil opens the edit sheet, which also holds `Move to next …` and `Archive goal`. A numeric goal's progress line is a button that opens a one-field `Update progress` sheet.
8. **Small rules.** Goals can be added to any period, past ones included. A PATCH cannot change a goal's kind or period (it is strict). A restored goal goes to the end of its period.

## Review Focus

1. **Week 53 and New Year**: on 2027-01-01, This week is `2026-W53` (`Dec 28, 2026 – Jan 3, 2027`). A goal moved from `2026-W53` lands in `2027-W01`, and `2027-W53` is refused because 2027 has 52 weeks. Pinned in Task 1 (validation), Task 2 (move) and Task 3 (page and label).
2. **A repeated Add goal or Move** (a double tap, or a retry after a timeout) → exactly one goal and one copy. Pinned in Task 1 (id replay), Task 2 (moving twice answers 200 with the same copy) and Task 4 (the sheet keeps its id across retries).
3. **Numbers typed the way a phone keyboard types them**: `2 500`, `1240,5`, `−5` with a typographic minus, `2,500` with a thousands comma, `0012`. They read as `2500.00` and `1240.50`, `−5` is refused as negative, `2,500` is refused with a hint, and `0012` reads as `12.00`. Pinned in Task 4 (`readGoalNumber`).
4. **A stale or hand-edited address** (`?period=2026-13`, a month key on the week tab, `?tab=decade`) → the current period of a valid tab, and no request with a bad key. Pinned in Task 3.
5. **Long titles and big numbers on a 390 px phone**: a 120-letter title with no space and a target of 999,999,999.99 `kilometrlər` → the page title wraps, nothing scrolls sideways, and the Home tile truncates. Pinned in Task 4 (e2e `expectPhoneLayout`) and Task 6 (the tile test).

---

## File structure (end of phase 4)

```
shared/src/modules/goals/   schemas.ts (GOAL_KINDS, GoalNumber, GoalsQuery, GoalCreate, GoalPatch, GoalReorder),
                            types.ts (GoalKind, GoalView), progress.ts (goalPercent), tiles.ts (GOALS_TILES,
                            GoalsWeekTile), index.ts
server/src/modules/goals/   schema.ts (goals), service.ts, routes.ts (goalsRouter), tiles.ts (goalsWeekTile), index.ts
server/drizzle/000N_goals_table.sql
web/src/modules/goals/      index.tsx, icons.tsx, GoalsPage.tsx, GoalList.tsx, GoalRow.tsx, GoalSheet.tsx,
                            ProgressSheet.tsx, ProgressBar.tsx, hooks.ts, format.ts, numberInput.ts, goalFixtures.ts,
                            tiles/GoalsTile.tsx
web/src/components/SortableList.tsx   only if Phase 2 left no reorderable list there (Task 5)
web/e2e/goals.spec.ts
```

---

### Task 1: The goals contract, the table, and the list and create API

**Files:**
- Create: `shared/src/modules/goals/{schemas,types,progress,index}.ts`, `server/src/modules/goals/{schema,service,routes,index}.ts`, `server/drizzle/000N_goals_table.sql` with its `meta/` snapshot and journal entry (generated)
- Modify: `shared/src/modules/index.ts` (`export * from './goals';`), `server/src/db/schema.ts` (`export * from '../modules/goals/schema';`), `server/src/modules/index.ts`; `shared/src/index.ts` only if it does not yet re-export `./periods`
- Test: `shared/test/goals.test.ts`, `server/test/goals.test.ts`, `server/test/constraints.test.ts`

**Interfaces:**
- Consumes: `PeriodKind` and `isPeriodKey` (Phase 2); `Uuid` (`shared/src/schemas.ts`); `toMinor` and `fromMinor`; `ServerModule` and `ModuleDeps` (`server/src/modules/types.ts`); `inList` and `createdAt` (`server/src/db/columns.ts`); `Db` (`server/src/db/client.ts`); `HttpError`.
- Produces:

```ts
// shared/src/modules/goals/schemas.ts
export const GOAL_KINDS = ['week', 'month', 'year'] as const satisfies readonly PeriodKind[];
export const GOAL_NUMBER_MESSAGE = 'Use a number from 0 to 999,999,999.99, with up to 2 decimals.';
export const GoalNumber = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/, GOAL_NUMBER_MESSAGE);
// GoalTarget = GoalNumber above zero ('The target must be more than zero.')
// GoalTitle = trimmed, 1–120 characters ('Give the goal a title.'); GoalUnit = trimmed, at most 12 characters
export const GoalsQuery;  // { kind, period, all?: '1' }
export const GoalCreate;  // { id?: Uuid, kind, period, title, target?: GoalTarget | null, unit?: GoalUnit, current?: GoalNumber }
export const GoalPatch;   // z.strictObject({ title, target: GoalTarget.nullable(), unit, current, done, archived }).partial()
export const GoalReorder; // { kind, period, ids: Uuid[] }
// shared/src/modules/goals/types.ts
export type GoalKind = (typeof GOAL_KINDS)[number];
export type GoalView = {
  id: string; kind: GoalKind; period: string; title: string;
  target: string | null; // '2500.00'
  current: string;       // so far, '1240.50'; '0.00' without a target
  unit: string;          // '' when none
  done: boolean; archived: boolean;
  moved: boolean;        // copied into the next period
  carried: boolean;      // a copy from the previous period
};
// shared/src/modules/goals/progress.ts
/** floor(current × 100 / target), in integer hundredths; may pass 100. */
export function goalPercent(current: string, target: string): number;
```
  - Each schema with a period refines it with `isPeriodKey(kind, period)`, putting an issue on `period`: `Use a week like 2026-W50.`, `Use a month like 2026-12.` or `Use a year like 2026.`. `GoalCreate` puts `Add a target first.` on `unit` (when not empty) or on `current` when there is no target. Zod 4 cannot `.extend` a refined object, so share a plain shape and refine each schema.
  - Table `goals` in `server/src/modules/goals/schema.ts`: `id uuid pk default gen_random_uuid()`, `kind text not null`, `period text not null`, `title text not null`, `target_hundredths bigint null`, `unit text not null default ''`, `current_hundredths bigint not null default 0`, `done boolean not null default false`, `position integer not null default 0`, `archived_at timestamptz null`, `moved_from uuid null references goals(id)` (self-reference typed with `AnyPgColumn`), `created_at`. Checks: `goals_kind` (`kind in (GOAL_KINDS)`), `goals_target_positive` (null or above 0), `goals_current_not_negative`, `goals_unit_needs_target` (`unit = '' or target_hundredths is not null`). `uniqueIndex('goals_moved_from_unique').on(movedFrom)`; `index('goals_period_idx').on(kind, period, position)`.
  - `server/src/modules/goals/service.ts`:
    - `listGoals(db: Db, query: { kind: GoalKind; period: string; includeArchived: boolean }): Promise<GoalView[]>`: ordered by position, then `created_at`, in one query. `moved` comes from a self left join (`alias(goals, 'copy')` on `copy.moved_from = goals.id`), and `carried` is `moved_from is not null`.
    - `goalView(db: Db, id: string): Promise<GoalView>`: 404 `not_found` when the goal is missing.
    - `createGoal(db: Db, input: GoalCreate): Promise<{ view: GoalView; created: boolean }>`: puts the goal at the end of its period (`max(position) + 1`, as day items do). A known id with the same kind, period, title, target, unit and so far gets the stored goal back with `created: false`; a known id with another body is 409 `id_conflict`. Use the insert-then-replay pattern of `insertOnce` in money's transactions service.
  - `goalsRouter(deps: ModuleDeps): Router`: `GET /` (`GoalsQuery` → `GoalView[]`) and `POST /` (201, or 200 on a replay).
  - `goalsModule: ServerModule = { id: 'goals', router: goalsRouter }`; `serverModules = [moneyModule, checklistModule, expensesModule, cryptoModule, goalsModule, homeModule]`.

- [ ] **Step 1: Write failing tests.**
  - `shared/test/goals.test.ts`:
    - `it.each([['2500', true], ['1240.5', true], ['0', true], ['999999999.99', true], ['-5', false], ['1000000000', false], ['1.234', false], ['1e3', false], ['', false]])('GoalNumber %s → %s')`
    - `it('refuses a zero target')`
    - `it('accepts 2026-W53 and refuses 2027-W53, 2026-12 on a week, 2026-13 and the day kind')` (Review Focus 1)
    - `it('asks for a target before a unit or a so-far number')` (both issues carry `Add a target first.`)
    - `it('keeps Azerbaijani letters in a title and trims it; refuses an empty or 121-character title')` (`'  Şəki səfərinə qənaət: ğ ı ö ü ç Ə  '` → trimmed and otherwise unchanged)
    - `it('refuses a kind or a period in a patch')`
    - `goalPercent`: `('1240.50', '2500.00')` → 49, `('0.00', '4.00')` → 0, `('11000.00', '10000.00')` → 110, `('999999999.99', '0.01')` → 9999999999900.
  - `server/test/goals.test.ts`:
    - `it('creates goals at the end of their period and lists the period in order')`: two week goals for `2026-W50` → 201 each. GET `?kind=week&period=2026-W50` lists them in order as `{ kind: 'week', period: '2026-W50', target: null, current: '0.00', unit: '', done: false, archived: false, moved: false, carried: false }`.
    - `it('stores a numeric goal with decimals and its unit')`: `{ target: '2500', unit: '$', current: '1240.5' }` → `target: '2500.00'`, `current: '1240.50'`.
    - `it('keeps Azerbaijani letters in the title')`.
    - `it('lists only the asked kind and period')`: a goal for month `2026-12` and one for week `2026-W51` are not in the `2026-W50` list.
    - `it('answers the stored goal when the same id is posted again, and 409 id_conflict for another body')`: 201, then 200 with the same view, then 409 for another title (Review Focus 2).
    - `it.each` → 400 `validation`: target `'-5'`, `'1000000000'`, `'1.234'`, `'0'`; a unit without a target; title `''` and 121 characters; period `'2027-W53'` on a week, `'2026-12'` on a week, kind `'day'`.
    - `it('answers 400 for a list without a valid kind and period, and 401 without a session')`.
  - `constraints.test.ts`: `describe('goals constraints')` → `goals_kind`, `goals_target_positive`, `goals_current_not_negative` and `goals_unit_needs_target` (23514), and a second copy of the same goal → `goals_moved_from_unique` (23505).
- [ ] **Steps 2–4.**
- [ ] **Step 5: Migration.** `npm run db:generate -w server -- --name=goals_table` writes the next `server/drizzle/000N_goals_table.sql`. Read it: one `CREATE TABLE "goals"` with its four checks, its self foreign key, its two indexes, no enum, and nothing touching another table. `npm run db:migrate -w server` succeeds on the dev database.
- [ ] **Step 6: Verify and commit** `Add the goals module with its table, shared schemas and the list and create API under /api/goals, with goal numbers kept as integer hundredths`

---

### Task 2: Edit, tick, progress, archive, reorder and move

**Files:**
- Modify: `server/src/modules/goals/{service,routes}.ts`
- Test: `server/test/goals.test.ts`

**Interfaces:**
- Consumes: Task 1's `GoalPatch`, `GoalReorder`, `goalView`, `listGoals`; `nextPeriod` (Phase 2).
- Produces:
  - `patchGoal(db: Db, id: string, patch: GoalPatch): Promise<GoalView>` applies these rules, in this order:
    1. An unknown id is 404 `not_found`.
    2. An archived goal takes only a patch with `archived: false`; anything else is 409 `goal_archived`.
    3. `target: null` also sets the unit to `''` and so far to 0. If, once the patch is applied, the goal has no target, then a non-empty `unit` or any `current` in the patch is 400 `goal_has_no_target`.
    4. A patch with `current` and without `done` ticks the goal when it takes so far from below the target to the target or above. Nothing else ticks or unticks a goal.
    5. `archived: true` sets `archived_at = now()`. `archived: false` clears it and puts the goal at the end of its period.
  - `reorderGoals(db: Db, input: GoalReorder): Promise<void>`: the ids must be exactly the period's unarchived goals, each once. They get positions 0…n−1 in one transaction; any other set of ids is 400 `invalid_reorder`.
  - `moveGoal(db: Db, id: string): Promise<{ view: GoalView; created: boolean }>`:
    - An unknown id is 404 `not_found`. A ticked goal is 409 `goal_done`, and an archived one is 409 `goal_archived`.
    - If the goal already has a copy (`moved_from = id`), that copy comes back with `created: false`.
    - Otherwise a copy goes to the end of `nextPeriod(kind, period)`, with the same title, target, unit and so far, not done, and `moved_from = id`.
    - A unique violation on `goals_moved_from_unique` (a twin request) answers with the copy.
  - Routes: `PATCH /:id` → 200 `GoalView`; `POST /reorder` → 204; `POST /:id/move` → 201, or 200 with the copy.

- [ ] **Step 1: Write failing tests** in `goals.test.ts`:
  - `it('edits the title, target, unit and so far')`.
  - `it('clears the unit and so far along with the target')`.
  - `it('refuses a unit or so far on a goal without a target: 400 goal_has_no_target')` (also `{ target: null, unit: 'km' }`).
  - `it('ticks and unticks a goal')`.
  - `it('ticks a goal when progress reaches its target, and leaves the tick alone otherwise')`:
    - At 3 of 4, `{ current: '4' }` → done.
    - `{ done: false }`, then `{ current: '4.5' }` → still not done.
    - `{ current: '2' }` → not done.
    - From 2, `{ current: '5', done: false }` → not done.
  - `it('refuses a kind or a period in a patch: 400 validation')`.
  - `it('archives a goal: gone from the list, listed with all=1 as archived')`.
  - `it('refuses any change to an archived goal except restoring it: 409 goal_archived')`.
  - `it('restores a goal to the end of its period')`.
  - `it('saves a new order for the period’s goals')`.
  - `it.each` → 400 `invalid_reorder`: an id left out, an id twice, another period's goal, an archived goal.
  - `it('moves an unfinished goal: a copy at the end of the next week with its title, target, unit and so far, and the original kept and marked moved')`: from `2026-W50` to `2026-W51`; the copy has `carried: true, done: false`, and the original has `moved: true`.
  - `it.each([['week', '2026-W52', '2026-W53'], ['week', '2026-W53', '2027-W01'], ['month', '2026-12', '2027-01'], ['year', '2026', '2027']])('moves a %s goal from %s to %s')` (Review Focus 1).
  - `it('answers the same copy when a goal is moved again')`: 201, then 200 with the same id, and one goal in the next period (Review Focus 2).
  - `it('refuses to move a ticked goal (409 goal_done) or an archived one (409 goal_archived)')`.
  - `it('answers 404 not_found for an unknown goal on PATCH and on move')`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: Verify and commit** `Let goals be edited, ticked, updated, archived, restored, reordered and moved to the next period through /api/goals, with a progress update that reaches the target ticking the goal`

---

### Task 3: The Goals page: nav entry, tabs, period switcher, progress and ticking

**Files:**
- Create: `web/src/modules/goals/{index.tsx,icons.tsx,GoalsPage.tsx,GoalList.tsx,GoalRow.tsx,ProgressBar.tsx,hooks.ts,format.ts,goalFixtures.ts}`, `web/e2e/goals.spec.ts`
- Modify: `web/src/modules/index.ts` (one line), `web/src/app/AppShell.test.tsx`, `web/e2e/support.ts` (`goTo` reaches Goals from the bar, if it lists the bar's names), any e2e step that counts nav entries
- Test: `web/src/modules/goals/{format.test.ts,GoalsPage.test.tsx}`, `web/src/app/AppShell.test.tsx`, `web/src/modules/contract.test.tsx`

**Interfaces:**
- Consumes: `WebModule`, `TileFrame`, `PeriodSwitcher`, `CheckRow`, `SkeletonRows`, `LoadError`, `useToast`, `useToday`, `formatDay`, `formatMonthYear`, `api`; `periodKey`, `periodStart`, `periodEnd`, `nextPeriod`, `previousPeriod` and `isPeriodKey`; `GoalView`, `GoalKind` and `goalPercent`.
- Produces:
  - `goalsModule: WebModule = { id: 'goals', nav: { label: 'Goals', to: '/goals', order: 40, icon: GoalsIcon }, routes: [{ path: '/goals', element: <GoalsPage /> }] }`; `webModules = [homeModule, expensesModule, checklistModule, goalsModule, moneyModule, cryptoModule]`. `GoalsIcon` is a 20 px flag drawn in `currentColor`.
  - `format.ts`:
    - `formatGoalNumber(value: string): string`
    - `PREFIX_UNITS = ['$', '€', '£']`; `formatGoalAmount(value: string, unit: string): string`
    - `formatGoalProgress(goal: Pick<GoalView, 'current' | 'target' | 'unit'>): string`
    - `formatPeriod(kind: GoalKind, key: string): string`
    - `relativePeriod(kind: GoalKind, key: string, today: string): string | null` → `This week`, `Last week`, `Next week` (month, year), or null.
  - `hooks.ts`:
    - `goalKeys = { all: ['goals'] as const, period: (kind: GoalKind, period: string) => ['goals', kind, period] as const }`
    - `goalsUrl(kind, period)` = `` `/api/goals?kind=${kind}&period=${period}&all=1` ``
    - `useGoals(kind, period)`: no placeholder data, so another period's goals never show in its place.
    - `useTickGoal(kind, period)`: `PATCH /api/goals/:id` with `{ done }`. The cached row flips at once and is put back on failure; when the request settles, `goalKeys.period(kind, period)` and `['home']` are invalidated.
  - `GoalsPage`:
    - An h1 `Goals` in the page title style.
    - Tabs `This week`, `This month` and `This year`: `role="tablist"`, tabs with `aria-selected`, a white segmented pill with the chosen tab `bg-ink text-white`. Use the shared tabs component if `web/src/components/` has one by now; otherwise copy the markup of Expenses' tabs.
    - The address follows Decision 6. Switching tabs and stepping push history entries. The current period is `periodKey(kind, useToday().date)`.
    - `PeriodSwitcher` with the step labels `Previous week`/`Next week` (and the month and year pairs). Its label is `formatPeriod`, with `relativePeriod` on a line under it.
    - The period's goals are rendered as `<GoalList key={kind + period} … />`.
  - `GoalList`:
    - A `TileFrame` with `tone="lilac"` titled `Goals`. With goals, the figure `1 of 3` follows (26 px / 800, with a hidden ` done`), then the rows.
    - Empty: the current or a future period shows `No goals for this week yet. Add the first one.` (`month`, `year`); a past one shows `No goals were set for that week.`
    - While loading: `SkeletonRows`. On failure: `LoadError` with `Couldn’t load these goals.`
  - `GoalRow`:
    - A `CheckRow` with the title and a tag: `From last week` when the goal is carried, `Moved to next week` when it was moved, with `month` and `year` on those tabs.
    - A numeric goal adds its progress text and percent on one line, then a `ProgressBar`.
    - Ticking calls `useTickGoal`; on failure, the toast `Couldn’t update the goal. Try again.`
    - Titles wrap anywhere (`[overflow-wrap:anywhere]`).
  - `ProgressBar({ percent, label }: { percent: number; label: string })`: `role="progressbar"`, `aria-label={label}`, `aria-valuemin={0}`, `aria-valuemax={100}`, `aria-valuenow={Math.min(percent, 100)}` and `aria-valuetext` `${percent}%`. The fill is drawn at `min(percent, 100)%`, with a 300 ms width transition and `motion-reduce:transition-none`.
  - `goalFixtures.ts`: `goal(overrides?: Partial<GoalView>): GoalView` and `goalsRoutes(kind, period, goals): Record<string, Route>`.

- [ ] **Step 1: Write failing tests.**
  - `format.test.ts`:
    - `formatGoalNumber`: `'2500.00'` → `'2,500'`, `'1240.50'` → `'1,240.50'`, `'0.00'` → `'0'`, `'0.05'` → `'0.05'`, `'999999999.99'` → `'999,999,999.99'`.
    - `formatGoalProgress`:
      - `$` with 1240.50 of 2500 → `'$1,240.50 of $2,500'`
      - `books` with 1 of 4 → `'1 of 4 books'`
      - `₼` with 500 of 1000 → `'500 of 1,000 ₼'`
      - no unit → `'0 of 10'`
    - `formatPeriod`:
      - `2026-W50` → `'Dec 7 – 13, 2026'`
      - `2026-W49` → `'Nov 30 – Dec 6, 2026'`
      - `2026-W53` → `'Dec 28, 2026 – Jan 3, 2027'`
      - `2026-W01` → `'Dec 29, 2025 – Jan 4, 2026'`
      - `2026-12` → `'December 2026'`
      - `2026` → `'2026'`
    - `relativePeriod`: the three words per kind; `('week', '2026-W48', '2026-12-08')` → null; `('week', '2026-W53', '2027-01-01')` → `'This week'`.
  - `GoalsPage.test.tsx`:
    - `it('opens on This week, Dec 7 – 13, 2026, and asks for 2026-W50 with archived goals')`: `GET /api/goals?kind=week&period=2026-W50&all=1`.
    - `it('switches to This month and This year and keeps the tab in ?tab=')`: `December 2026` and `kind=month&period=2026-12`; `2026` and `kind=year&period=2026`.
    - `it('steps back and forward a period and drops ?period= on the current one')`: Previous week → `?period=2026-W49`, `Nov 30 – Dec 6, 2026` and `Last week`; Next week twice → `Dec 14 – 20, 2026` and `Next week`.
    - `it.each(['?period=2026-13', '?period=2026-12', '?tab=decade', '?tab=month&period=2026-W50'])('shows the current period for %s and asks for no other')` (Review Focus 4).
    - `it('opens on 2026-W53, Dec 28, 2026 – Jan 3, 2027, on New Year’s Day 2027')`, with the system time `2027-01-01T08:00:00Z` (Review Focus 1).
    - `it('shows a numeric goal’s progress, percent and bar')`: `$1,240.50 of $2,500`, `49%` and `aria-valuenow` 49; a goal at 11,000 of 10,000 shows `110%` with `aria-valuenow` 100.
    - `it('shows 1 of 3 and the empty lines for this, a past and a future period')`.
    - `it('ticks a goal at once, and puts it back with a toast when saving fails')`.
    - `it('tags a copy From last week and a moved goal Moved to next week, with month and year words on those tabs')`.
    - `it('never shows the previous period’s goals while the next one loads')`.
  - `AppShell.test.tsx`: `it('has a bottom nav with Home, Expenses, Checklist, Goals and More')` replaces the four-entry case.
  - `contract.test.tsx` stays as it is, with one exception. Goals is the fourth module nav entry, so Phase 1's dummy module becomes a fifth. If `it('registers a dummy module’s nav entry and page with no other edits')` fails for that reason alone, give the dummy `more: [{ label: 'Dummy', to: '/dummy', order: 40 }]` instead of `nav`, reach it through More, and change nothing else.
- [ ] **Steps 2–4.**
- [ ] **Step 5: e2e.** Start `web/e2e/goals.spec.ts` with `test.describe.configure({ mode: 'serial' })` and `test.beforeAll(() => resetDatabase())`. Later tasks add tests that build on the data these leave. Each test gets a fresh page, so each one starts with `logIn(page)` and `goTo(page, 'Goals')`, which opens This week. `test('finds Goals in the nav and walks its periods')`:
  - The bar's links are Home, Expenses, Checklist and Goals, then the More button.
  - Goals shows the h1 `Goals` with `This week` selected and `No goals for this week yet. Add the first one.`
  - Previous week → `No goals were set for that week.`
  - This month → `No goals for this month yet. Add the first one.`
  - This year, then Previous year → `No goals were set for that year.`
  - `expectPhoneLayout(page)`; screenshot `goals-empty`.
- [ ] **Step 6: Look at it.** Compare `goals-empty` at 390 px (chromium-reduced-motion) with `dashboard.html`: the lilac tile, radii, the tab pill, type sizes, no grey shadows, no all-caps, 44 px targets. Fix what differs.
- [ ] **Step 7: Verify and commit** `Add the Goals page as the fourth nav entry, with week, month and year tabs, a period switcher, progress bars and ticking`

---

### Task 4: Add, edit and update progress

**Files:**
- Create: `web/src/modules/goals/{GoalSheet.tsx,ProgressSheet.tsx,numberInput.ts}`
- Modify: `web/src/modules/goals/{GoalList.tsx,GoalRow.tsx,hooks.ts}`, `web/e2e/goals.spec.ts`
- Test: `web/src/modules/goals/{numberInput.test.ts,GoalSheet.test.tsx,ProgressSheet.test.tsx}`

**Interfaces:**
- Consumes: `BottomSheet`, `TextField`, `Field`, `TextInput`, `SubmitButton`, `SaveAlert`, `PRIMARY_BUTTON_CLASS`, `useFormErrors`, `newId`, `useToast`; `toMinor` and `fromMinor`; Task 3's `goalKeys`, `formatGoalAmount` and `formatGoalProgress`.
- Produces:
  - `readGoalNumber(raw: string): { ok: true; value: string } | { ok: false; reason: 'empty' | 'negative' | 'too_large' | 'invalid' }`:
    - All whitespace is removed, and a decimal comma reads as a point.
    - At most 2 decimals are allowed.
    - A leading `-` or `−` → negative; more than 9 whole digits after leading zeros → too_large.
    - The value is made canonical through `fromMinor(toMinor(…))`.
  - `GOAL_NUMBER_ERRORS = { negative: 'Use a number of 0 or more.', too_large: 'Use a number under 1,000,000,000.', invalid: 'Enter a number like 2500 or 12.5.' }`, `ZERO_TARGET_ERROR = 'The target must be more than zero.'`, `TARGET_FIRST_ERROR = 'Add a target first.'`.
  - `goalNumberInput(value: string): string` gives a field's starting text, with no thousands commas, because a comma is a decimal there: `'2500.00'` → `'2500'`, `'1240.50'` → `'1240.50'`.
  - `useAddGoal(kind, period)` (`POST /api/goals`) and `useUpdateGoal(kind, period)` (`PATCH /api/goals/:id` with any `GoalPatch`). When either settles, it invalidates `goalKeys.period(kind, period)` and `['home']`.
  - `GoalSheet({ open, kind, period, goal, onClose }: { open: boolean; kind: GoalKind; period: string; goal: GoalView | null; onClose(): void })`:
    - Add (`goal` null): heading `Add goal`, button `Add goal`, toast `Goal added`. Edit: heading `Edit goal`, button `Save goal`, toast `Goal saved`.
    - Fields:
      - `Title`, `maxLength` 120.
      - `Target (optional)`, hint `A number to reach, like 2500 or 4.`
      - `Unit (optional)`, hint `Like $ or books.`, `maxLength` 12.
      - `So far`, shown once Target has text, where empty means 0.
      - The number fields use `inputMode="decimal"`.
    - The add body is `{ id, kind, period, title }`, plus `target`, `unit` and `current` when there is a target. `id` comes from `newId()` once per opening, so a retry after a failure sends the same id.
    - The edit body is `{ title, target, unit, current }`, or `{ title, target: null }` once Target is emptied.
    - `useFormErrors` knows two codes: `goal_has_no_target` → `Add a target first.` on `current`, and `goal_archived` → `This goal is archived. Restore it first.`
  - `ProgressSheet({ open, kind, period, goal, onClose })`:
    - Heading `Update progress`, with the goal's title under it.
    - One field, `So far`, starting at `goalNumberInput(goal.current)`, with the hint `of $2,500` (`formatGoalAmount` of the target).
    - Button `Update progress` → `PATCH { current }` → toast `Progress updated`.
  - On the page:
    - An `Add goal` pill (`PRIMARY_BUTTON_CLASS`) sits under the rows in the lilac tile.
    - Each row has a 44 px pencil button named `Edit <title>` that opens `GoalSheet`.
    - A numeric goal's progress line becomes a button that opens `ProgressSheet`. Its name begins `Update progress for <title>` and contains the visible progress text.

- [ ] **Step 1: Write failing tests.**
  - `numberInput.test.ts` (Review Focus 3):
    - `it.each` accepted: `['2500', '2500.00']`, `['2 500', '2500.00']`, `['1240,5', '1240.50']`, `[' 0.75 ', '0.75']`, `['0', '0.00']`, `['0012', '12.00']`, `['999999999.99', '999999999.99']`.
    - `it.each` refused: `['', 'empty']`, `['-5', 'negative']`, `['−5', 'negative']`, `['1000000000', 'too_large']`, `['1.234', 'invalid']`, `['2,500', 'invalid']`, `['1e3', 'invalid']`, `['12.', 'invalid']`, `['abc', 'invalid']`.
    - `goalNumberInput`: the two cases above.
  - `GoalSheet.test.tsx`:
    - `it('adds a plain goal to the period on screen with a client id and says Goal added')`: the body is `{ id: <uuid>, kind: 'week', period: '2026-W50', title: 'Ağrısız qaçış' }`.
    - `it('adds a numeric goal typed with a space and a decimal comma')`: Target `2 500`, Unit `$`, So far `1240,5` → `{ target: '2500.00', unit: '$', current: '1240.50' }`.
    - `it.each` → the message on the field and no request sent:
      - Target `-5` → `Use a number of 0 or more.`
      - Target `1234567890` → `Use a number under 1,000,000,000.`
      - Target `1.234` → `Enter a number like 2500 or 12.5.`
      - Target `0` → `The target must be more than zero.`
      - Unit `books` with no target → `Add a target first.`
      - An empty title → `Give the goal a title.`
    - `it('sends the same id when Add goal is pressed again after a failure')`: the first POST answers 500, and the second carries the same `id` (Review Focus 2).
    - `it('saves an edit, and sends target null once the target is emptied')`.
    - `it('shows the server’s message next to its field for a validation answer')`.
  - `ProgressSheet.test.tsx`:
    - `it('updates progress with a decimal comma and says Progress updated')`: `3,5` → `PATCH { current: '3.50' }`.
    - `it('refuses an empty, negative or absurd number without a request')`.
    - `it('shows the goal ticked once the answer says it reached its target')`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: e2e** (in `goals.spec.ts`, after Task 3's test).
  - `test('adds, edits, updates and ticks goals')`:
    1. Add `Şəki səfərinə qənaət` with Target `2 500` and Unit `$` → `Goal added`, and the row shows `$0 of $2,500` and `0%`.
    2. Add `Oxu: “Əli və Nino”` with Target `4` and Unit `books`, then add `Ağrısız qaçış`.
    3. In Add goal, Target `-5` → `Use a number of 0 or more.`, `1234567890` → `Use a number under 1,000,000,000.` and `1.234` → `Enter a number like 2500 or 12.5.`; close the sheet.
    4. Update progress for Şəki with `1240,5` → `Progress updated`, `$1,240.50 of $2,500` and `49%`.
    5. Update progress for Oxu with `4` → its checkbox is checked and it reads `4 of 4 books`.
    6. Tick `Ağrısız qaçış`, then edit it to `Ağrısız qaçış, 5 km` → `Goal saved`.
    7. A reload keeps all of it.
    8. `expectFocusInClear` on the sheet's Title; screenshots `goals-week` and `goals-sheet`.
  - `test('a long goal fits on a phone')` (Review Focus 5): on Next week, add a goal titled `'Şəkiyəqədərqaçış'.repeat(8).slice(0, 120)` with Target `999999999.99` and Unit `kilometrlər` → `expectPhoneLayout(page)`; then go back to This week.
- [ ] **Step 6: Verify and commit** `Add, edit and update goals from sheets on the Goals page, reading numbers typed with spaces and decimal commas and refusing negatives and numbers past a billion`

---

### Task 5: Reorder, move to the next period, archive and restore

**Files:**
- Create: `web/src/components/SortableList.tsx`, only when no reorderable list exists there yet (see below)
- Modify: `web/src/modules/goals/{GoalList.tsx,GoalRow.tsx,GoalSheet.tsx,hooks.ts}`, `web/e2e/goals.spec.ts`
- Test: `web/src/modules/goals/GoalList.test.tsx`, `web/src/components/components.test.tsx` (when `SortableList` is created)

**Interfaces:**
- Consumes: `ArchivedGroup`, `SECONDARY_BUTTON_CLASS`; Task 4's `useUpdateGoal` and `GoalSheet`; Task 3's `goalKeys`.
- Produces:
  - **Reordering.** Phase 2 reorders day items and template items, so it may have left a reorderable list in `web/src/components/` (`grep -l "Reorder.Group" web/src/components`). If it did, use it. If not, create the component below, following the checklist's day list from Phase 1: a 44 px drag handle; Move up and Move down buttons that stay visually hidden until focused, in a group named by the row; rows that animate in and out; nothing that moves under reduced motion; and no handle or buttons when there is a single item. The checklist keeps its own list.

```ts
export function SortableList<T>(props: {
  items: readonly T[];
  getId(item: T): string;
  /** Names the row's Move up / Move down group. */
  getLabel(item: T): string;
  renderItem(item: T): ReactNode;
  /** The whole new order, after a drop or a Move button. */
  onReorder(ids: string[]): void;
}): ReactNode;
```
  - `useReorderGoals(kind, period)`: `POST /api/goals/reorder` with `{ kind, period, ids }`, where `ids` are the active goals only. The cache takes the new order at once and gets the old one back on failure, with the toast `Couldn’t save the order. Try again.`
  - `useMoveGoal(kind, period)`: `POST /api/goals/:id/move`, then invalidates `['goals']` and `['home']`.
  - In edit mode, `GoalSheet` gains two secondary pills under `Save goal`:
    - `Move to next week` (`month`, `year`), offered only when the goal is neither done nor moved → toast `Moved to next week`, and the sheet closes.
    - `Archive goal` → `PATCH { archived: true }` → toast `Goal archived`, and the sheet closes.
    - Failure toasts: `Couldn’t move the goal. Try again.` and `Couldn’t archive the goal. Try again.`
  - **Archived goals.** The period's archived goals sit in an `ArchivedGroup` (`Archived (n)`) at the bottom of the lilac tile. Each shows its title and a `Restore` secondary pill named `Restore <title>` → `PATCH { archived: false }` → toast `Goal restored`. On failure: `Couldn’t restore the goal. Try again.` The empty line counts active goals only.

- [ ] **Step 1: Write failing tests** in `GoalList.test.tsx`:
  - `it('saves a new order with Move down, sending only the active goals')`.
  - `it('puts the old order back and says so when saving the order fails')`.
  - `it('moves an unfinished goal to next week from its sheet')`: `POST /api/goals/g-1/move` → `Moved to next week`, and the reloaded row is tagged `Moved to next week`.
  - `it('offers no Move for a ticked goal or one already moved')`.
  - `it('names the move by the tab: Move to next month, Move to next year')`.
  - `it('archives a goal from its sheet and restores it from Archived (1)')`.
  - `it('shows the empty line and the Archived group when every goal is archived')`.
  - If `SortableList` is created, `components.test.tsx` adds `it('reorders with Move up and Move down, and shows no controls for one item')`.
- [ ] **Steps 2–4.**
- [ ] **Step 5: e2e.** `test('reorders, moves, archives and restores goals')`:
  1. Focus `Move down` in the `Şəki səfərinə qənaət` group and press it → the order is Oxu, Şəki, Ağrısız, and a reload keeps it.
  2. Edit Şəki → `Move to next week` → `Moved to next week`, and the row carries that tag.
  3. Next week → the copy is tagged `From last week` and reads `$1,240.50 of $2,500`; go back.
  4. Edit `Ağrısız qaçış, 5 km` → `Archive goal` → `Goal archived`.
  5. `Archived (1)` → Restore → `Goal restored`, and the goal is back, last in the list.
  6. Screenshot `goals-moved`.
- [ ] **Step 6: Verify and commit** `Reorder goals, move an unfinished goal to the next week, month or year, and archive and restore goals on the Goals page`

---

### Task 6: The Goals tile on Home, and the docs

**Files:**
- Create: `shared/src/modules/goals/tiles.ts`, `server/src/modules/goals/tiles.ts`, `web/src/modules/goals/tiles/GoalsTile.tsx`
- Modify: `shared/src/modules/goals/index.ts`, `shared/src/modules/index.ts` (`...Object.values(GOALS_TILES)` in `TILE_IDS`), `server/src/modules/goals/index.ts` (`tiles`), `web/src/modules/goals/index.tsx` (`tiles`), `web/src/test-utils.ts` (`emptyHomeRoutes`), `web/e2e/{goals,setup}.spec.ts`, `web/e2e/screenshots/**`, `CLAUDE.md`, `README.md`
- Test: `server/test/home.test.ts`, `web/src/modules/goals/tiles/GoalsTile.test.tsx`; `server/test/modules.test.ts` and `web/src/modules/contract.test.tsx` pass unchanged

**Interfaces:**
- Consumes: `TileProvider`, `defineTile`, `TileProps`, `TileFrame`; Task 1's `goalPercent`; Task 3's `ProgressBar` and `formatGoalProgress`; `periodKey`.
- Produces:

```ts
// shared/src/modules/goals/tiles.ts
export const GOALS_TILES = { week: 'goals-week' } as const;
export type GoalsWeekTile = {
  week: string;  // this week's key, '2026-W50'
  done: number;
  total: number; // this week's goals that are not archived
  furthest: { title: string; current: string; target: string; unit: string; percent: number } | null;
};
```
  - `goalsWeekTile: TileProvider<GoalsWeekTile>` (`load(deps, { today })`):
    - Reads the unarchived goals of `periodKey('week', today)`, `periodKey('month', today)` and `periodKey('year', today)` in one query.
    - `furthest` follows Decision 5.
    - `goalsModule.tiles = [goalsWeekTile]`.
  - On the web: `defineTile<GoalsWeekTile>({ id: GOALS_TILES.week, title: 'Goals', order: 50, size: 'half', Component: GoalsTile })`, framed by `TileFrame` with title `Goals`, `to="/goals"` and `tone="lilac"`. Following the mockup's `.goals` tile:
    - The first row reads `This week` and `1 of 3` (12 px / 600, with a hidden ` done`), with a `ProgressBar` at done/total.
    - The second row shows the furthest goal's title (`truncate`) and `62%`, with a `ProgressBar` named by the title and a hidden `$6,200 of $10,000`.
    - When `total` is 0, the first row reads `This week` and `None yet`, with no bar.
    - With no goals at all, the tile reads `No goals for this week yet. Add one on the Goals page.`
  - `emptyHomeRoutes()` answers `goals-week` with `{ week: periodKey('week', today), done: 0, total: 0, furthest: null }`.

- [ ] **Step 1: Write failing tests.**
  - `home.test.ts`:
    - `it('gives the goals tile this week’s ticked count and the furthest unfinished numeric goal of this week, month or year')`. On `TEST_TODAY`:
      - Week `2026-W50`: `Gym` (done), `Read 4 books` (1 of 4), and an archived done goal.
      - Week `2026-W51`: one goal.
      - Month `2026-12`: `Save $10k`, 6,200 of 10,000 in `$`.
      - Year `2026`: `Read 24 books`, 22 of 24, ticked.
      - Expected: `{ week: '2026-W50', done: 1, total: 2, furthest: { title: 'Save $10k', current: '6200.00', target: '10000.00', unit: '$', percent: 62 } }`.
    - `it('gives zeros and no furthest goal without goals')`.
    - `it('breaks a tie toward the week')`.
  - `GoalsTile.test.tsx`:
    - `it('shows this week’s ticked count with its bar')`: `1 of 3`, `aria-valuenow` 33.
    - `it('shows the furthest goal with its percent and its progress for screen readers')`.
    - `it('shows 110% with a full bar past the target')`.
    - `it('says None yet for an empty week beside a month goal')`.
    - `it('says what to do when there are no goals at all')`.
    - `it('truncates a 120-character title')`: the title element has `truncate` (Review Focus 5).
- [ ] **Steps 2–4.**
- [ ] **Step 5: e2e.**
  - `goals.spec.ts`, `test('shows this week on the Home tile')`: on This month, add `Save $10k` with Target `10000`, Unit `$` and So far `6200`. Home's Goals tile then reads `2 of 3`, then `Save $10k` and `62%`. Tapping the tile opens Goals; `expectPhoneLayout(page)` on Home.
  - `setup.spec.ts`: the empty Home shows `No goals for this week yet. Add one on the Goals page.`
  - Run `npm run e2e` and stage the screenshots it rewrote (`git status web/e2e/screenshots`).
- [ ] **Step 6: Look at it.** Compare Home and every `goals-*` screenshot at 390 px with `dashboard.html`'s `.goals` tile and the Global Constraints (lilac, ink bars on ink at 14 %, radii, type sizes, no all-caps, 44 px targets, nothing hidden behind the nav or Add expense). Fix what differs.
- [ ] **Step 7: Docs.**
  - `CLAUDE.md`:
    - Add goals to the module list.
    - Add one Architecture bullet: goals live in `goals`, keyed by kind and period key (`shared/src/periods.ts`), with numbers in integer hundredths. A progress update that reaches the target ticks the goal. Move copies an unfinished goal into the next period once (`moved_from` is unique). Archiving uses `archived_at`.
    - The nav reads Home, Expenses, Checklist, Goals, More.
  - `README.md`: the feature list names Goals.
- [ ] **Step 8: Verify and commit** `Add the Goals tile to Home with this week’s ticked count and the goal furthest along, and describe the goals module in CLAUDE.md and the README`
