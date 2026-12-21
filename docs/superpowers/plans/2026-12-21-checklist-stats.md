# Checklist stats Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Checklist → Stats page (habits, day score, partial credit, tick times) and a Home streak tile, plus a
`completed_at` column that records when a to-do is ticked.

**Architecture:** Pure counting functions in `src/server/src/modules/checklist/stats.ts` turn plain rows into the
view; `GET /api/checklist/stats` and the `checklist-streak` tile both call them. The web page draws the view.

**Tech Stack:** Express 5, Drizzle on Postgres 17, zod, React 19, TanStack Query, Tailwind 4 (existing).

**Spec:** `docs/superpowers/specs/2026-12-21-checklist-stats-design.md` (the counting rules there are the contract).

## Global Constraints

- TypeScript, single quotes, 120 columns (`.prettierrc.json`).
- Every personal read goes through `mine(table, scope)`; "today" comes from `scope.clock`, never `new Date()`.
- Colors only from `theme.css` tokens; works in light and dark; every figure `num num-public`; every chart a hidden
  `ChartTable`.
- All copy in `messages.ts`, English and Azerbaijani (`const az: typeof en`), sentence case, typographic apostrophe.
- Tests lean (owner): one unit test file for the counting rules; fix only tests the change breaks. No browser tests.
- No commits unless the owner asks (overrides the skill's commit steps).

## Review Focus

1. A habit with no rows at all, or whose template was deleted before the range: not listed, no crash.
2. A future period (next week): every cell `none`, scores null, no division by zero.
3. Today not ticked yet: never breaks the current streak, never lowers a rate (pinned in Task 2's tests).
4. Dec 12/13/17 style days, everything dropped (some ticked): ticked rows count done, the rest are rest days, the
   streak survives (pinned in Task 2's tests).
5. A one-off created on day A and ticked on day B: 0 on A, 1 on B, and never counted on the days between (pinned in
   Task 2's tests).

---

### Task 1: Record the tick moment

**Files:**
- Modify: `src/server/src/modules/checklist/schema.ts` (add `completedAt: timestamp('completed_at', { withTimezone: true })`)
- Create: `src/server/drizzle/0028_checklist_completed_at.sql` (via `npm run db:generate -w src/server -- --name=checklist_completed_at`)
- Modify: `src/server/src/modules/checklist/service.ts` (`patchDayItem`)
- Modify: `src/server/src/clock.ts` (add `minuteOf(moment: Date): number` to `Clock` and `systemClock`)

**Interfaces:**
- Produces: `day_items.completed_at` (nullable), `Clock.minuteOf(moment)` (minutes since midnight in the clock's zone).

- [ ] In `patchDayItem`, when `completedOn` goes null → date set `completedAt: sql\`now()\``; when it goes date → null
  set `completedAt: null`; date → another date leaves it alone. Grep for other writers of `completedOn` (fill, archive,
  restore, copy paths) and apply the same rule where a tick starts or ends.
- [ ] `npm run db:generate -w src/server -- --name=checklist_completed_at`; check the SQL is one `ALTER TABLE … ADD
  COLUMN "completed_at" timestamp with time zone`.
- [ ] `npm run typecheck`. Expected: clean.

### Task 2: Shared types and the counting rules

**Files:**
- Modify: `src/shared/src/modules/checklist/tiles.ts` (`streak: 'checklist-streak'`, `StreakTile`)
- Create: `src/shared/src/modules/checklist/stats.ts` (exported from the folder's `index.ts`)
- Create: `src/server/src/modules/checklist/stats.ts`
- Test: `src/server/test/checklist-stats.test.ts` (pure, no database)

**Interfaces (shared):**
```ts
export const STATS_KINDS = ['week', 'month', 'year'] as const; export type StatsKind = (typeof STATS_KINDS)[number];
export const StatsQuery = z.object({ kind: z.enum(STATS_KINDS).default('week'), period: z.string().optional() });
export type HabitCellState = 'done' | 'partial' | 'rest' | 'miss' | 'pending' | 'not_due' | 'none';
export type HabitDayCell = { date: string; state: HabitCellState; credit: number }; // credit 0..1
export type HabitWeekCell = { week: string; rate: number | null };                 // year view
export type HabitStats = { templateItemId: string; templateId: string; templateName: string; text: string;
  doneRate: number | null; currentStreak: number; bestStreak: number; usualMinute: number | null;
  days: HabitDayCell[]; weeks: HabitWeekCell[] };                                    // days for week/month, weeks for year
export type DayScore = { date: string; score: number | null; inProgress: boolean }; // every day of the range
export type StatsSummary = { average: number | null; previousAverage: number | null; perfectDays: number;
  bestWeekday: number | null; worstWeekday: number | null; longestStreak: number };
export type ChecklistStatsView = { kind: StatsKind; period: string; from: string; to: string; today: string;
  habits: HabitStats[]; days: DayScore[]; summary: StatsSummary; hours: number[] };  // hours.length === 24
export type StreakTile = { date: string; habits: { templateItemId: string; text: string; current: number; best: number }[] };
```

**Interfaces (server `stats.ts`):**
```ts
export type StatsTemplate = { id: string; name: string; schedule: DaySchedule; endsOn: string | null };
export type StatsHabit = { id: string; templateId: string; text: string; position: number; endsOn: string | null };
export type StatsRow = { createdFor: string; completedOn: string | null; templateItemId: string | null;
  dropped: boolean; archived: boolean; subItems: SubItemView[]; tickedDay: string | null; tickedMinute: number | null };
export type StatsInput = { templates: StatsTemplate[]; habits: StatsHabit[]; rows: StatsRow[]; today: string };
export function checklistStats(input: StatsInput, kind: StatsKind, period: string): ChecklistStatsView;
export function streakTile(input: StatsInput): StreakTile;
```
`endsOn` = the user-zone day of the earliest of the template's `archived_at`/`deleted_at` (habit: its item's
`deleted_at`, or its template's `endsOn` if earlier); a habit is due only on days before it.

Rules to implement (from the spec, made exact):
- `credit(row, day)`: `completedOn === day` → 1; templated row with any `completedOn` → 1; one-off ticked on another
  day → 0; otherwise ticked leaves / all leaves (a leaf has no `subItems`), 0 without sub-items.
- Habit start = its earliest row's `createdFor` (any row). Not listed if it has none, or if start > min(to, today), or
  `endsOn <= from`.
- Habit day `d` (start ≤ d ≤ today, d < endsOn): row live (not dropped, not archived) or schedule due
  (`kind === 'none'` or `occurrenceIn(schedule, d) !== null`) makes it due. State: done (credit 1, dropped/archived
  included), else rest (row dropped or archived), else partial (0 < credit < 1), else miss; on `d === today` anything
  but done is `pending`. Not due → `not_due`; before start, after today or from `endsOn` → `none`.
- `doneRate` = Σ credit over done/partial/miss cells in the range ÷ their count; null when none.
- `currentStreak`: walk back from today (today counts only if done), done +1, rest/not_due/pending skip, partial or
  miss stops. `bestStreak`: the longest such run over the whole history.
- Year view `weeks`: one per ISO week with a day in the year (`periodKey('week', d)`), rate over the year's days only.
- Day score for `d`: own live rows (`createdFor === d`) by `credit(row, d)` plus live one-offs with
  `createdFor < d && completedOn === d` at 1; `score = Σ / count`, null at count 0 or `d > today`.
- Summary: `average` = mean of scores of days `< today`; `previousAverage` the same over `previousPeriod`;
  `perfectDays` = days `<= today` with score 1; weekday means over days `< today`; best/worst null with fewer than two
  weekdays with data, ties to the earlier weekday; `longestStreak` = max `currentStreak` of listed habits.
- `hours[h]` counts rows with `tickedDay === completedOn`, `completedOn` in the range, `floor(tickedMinute / 60) === h`;
  `usualMinute` = median (lower middle) of the same minutes for the habit's rows, null without any.
- `streakTile`: habits not ended by today with any row, sorted current desc, best desc, template name, position.

- [ ] **Write the failing tests** in `src/server/test/checklist-stats.test.ts` (template schedule `none`, habit `h1`,
  today `2026-12-21`, kind `week`, period `2026-W52`):
  - `counts a never-opened day as a miss and a dropped day as rest`: rows 12-14 done, 15 dropped, no row 16, 17-20
    done → `currentStreak` 4 (17–20), `bestStreak` 4 (12–14 run of 3 survives the rest day 15 but 16 breaks it).
  - `leaves today out until it is done`: today's row not done → cell `pending`, streak unchanged, rate excludes it;
    ticked → streak +1.
  - `gives partial credit by leaves`: a row with sub-items `[{done:true},{done:true},{done:false}]` → credit ≈ 0.667,
    state `partial`, breaks the streak.
  - `counts a ticked dropped row as done` (the Dec 12 case).
  - `scores a carried one-off only on the day it is ticked`: one-off created 15, ticked 18 → day 15 has it at 0, days
    16–17 do not count it, day 18 at 1; a day with only a waiting one-off scores null.
  - `returns empty cells for a future week`: period `2026-W53` → all habit cells `none`, every score null, average null.
  - `counts tick hours only for same-day ticks`: `tickedDay` ≠ `completedOn` is ignored; `usualMinute` is the median.
- [ ] Run `npm test -w src/server -- test/checklist-stats.test.ts`. Expected: FAIL (module missing).
- [ ] Implement the shared types and `stats.ts`.
- [ ] Run it again. Expected: PASS.

### Task 3: Endpoint and Home tile

**Files:**
- Create: `src/server/src/modules/checklist/statsService.ts` (`loadStatsInput(scope: Scope, timeZone: string): Promise<StatsInput>`)
- Modify: `src/server/src/modules/checklist/routes.ts` (`GET /stats`), `tiles.ts` (`streakTile` provider)
- Modify: `src/server/test/isolation.test.ts` (B's `GET /api/checklist/stats` shows none of A's habits)

**Interfaces:**
- Consumes: Task 2's `checklistStats`, `streakTile`, `StatsQuery`; Task 1's `Clock.minuteOf`.
- Produces: `GET /api/checklist/stats?kind=&period=` → `ChecklistStatsView` (400 `validation` for a period of the
  wrong kind; missing period = current); tile `checklist-streak` → `StreakTile`.

- [ ] `loadStatsInput`: three `mine(...)` selects (templates incl. archived/deleted, items incl. deleted, all day
  rows), mapping timestamps to days with `scope.clock.dayOf` and `completedAt` to `tickedDay`/`tickedMinute`.
- [ ] Route and tile; run `npm test -w src/server -- test/isolation.test.ts test/home.test.ts test/modules.test.ts`;
  fix expectations that list every tile. Expected: PASS.

### Task 4: Stats page

**Files:**
- Create: `src/web/src/lib/periodLabel.ts` (move `formatPeriod` and `relativePeriod` out of `goals/format.ts`, which
  re-exports them, with their copy)
- Create: `src/web/src/components/PeriodTabs.tsx` (the Week | Month | Year tablist from `GoalsPage`, which then uses it)
- Create: `src/web/src/modules/checklist/stats/StatsPage.tsx`, `HabitGrid.tsx`, `DayHeatmap.tsx`, `TickHours.tsx`,
  `messages.ts`
- Modify: `src/web/src/modules/checklist/hooks.ts` (`useChecklistStats(kind, period)`, key `['checklist-stats', kind, period]`)
- Modify: `src/web/src/modules/checklist/index.tsx` (route `/checklist/stats`, nav child Stats / Statistika)
- Modify: `src/web/src/modules/checklist/ChecklistPage.tsx` (phone pill to Stats beside Templates)
- Modify: `src/web/src/modules/checklist/hooks.ts` tick/untick paths: also invalidate `['checklist-stats']`

**Interfaces:**
- Consumes: `ChecklistStatsView` (Task 2), the endpoint (Task 3).

- [ ] `PeriodTabs` + `periodLabel` extraction; `npm test -w src/web -- src/modules/goals` stays green.
- [ ] `StatsPage`: title, `PeriodTabs` + `PeriodSwitcher` row (`?tab=`, `?period=` as on Goals), then summary row,
  habit grid (grouped by template), day heatmap (week 7 cells, month Monday-first calendar, year 53 × 7 grid), tick
  hours (24 bars, empty state). Cells: done full, partial shaded by credit, rest quiet mark, miss outlined empty,
  pending dashed, not due and none blank. Each section has a `ChartTable`.
- [ ] `npx tsx src/web/scripts/check-contrast.ts` and `npm run typecheck`. Expected: clean.

### Task 5: Streak tile

**Files:**
- Create: `src/web/src/modules/checklist/tiles/StreakTile.tsx` (`defineTile<StreakTile>`, id `CHECKLIST_TILES.streak`,
  size `half`, order 35, opens `/checklist/stats`)
- Modify: `src/web/src/modules/checklist/index.tsx` (`tiles`)

- [ ] The biggest current streak as the figure (`halfTileFigureSize`), its habit under it, up to three more habits
  with their streaks; empty state points to Templates.
- [ ] `npm test -w src/web -- src/modules/contract.test.tsx src/modules/home`. Expected: PASS.

### Task 6: Ship

- [ ] `npm run typecheck`, `npm test -w src/server -- test/checklist-stats.test.ts`, the touched web tests.
- [ ] `npm run up`, check `GET /api/checklist/stats` on the real app, then `make desktop-install` in the background.
- [ ] Update `docs/status.md` and `CLAUDE.md` (the checklist module, the tile list).
