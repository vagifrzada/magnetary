# Checklist stats: design

Date: 2026-12-21. Status: approved 2026-12-21 and built.

## Why

The owner fills a daily checklist from a template of habits (today: Morning routine, Take supplements, Stay up to date,
Read book, Plan the next day) and adds one-off to-dos. Nothing tells them how consistent they are. They want a page
that answers "which habits am I keeping, how good are my days, when do I do things", and a Home tile with their
current streak to keep them going.

What they chose, in their words: time tracking through a new `completed_at` column, the habit tracker, the day score,
partial credit for sub-items, and the current streak on a Home tile.

## Goals

1. **Time tracking.** Store the moment a to-do becomes done, so the stats can show when things get ticked.
2. **Habit tracker.** Per habit (a template item): done rate for the chosen week, month or year, current and best
   streak, its usual tick time, and one cell per day (per week in the year view).
3. **Day score.** The share of each day's list done, on a heatmap, with the average, the change from the previous
   period, perfect days and the best and worst weekday.
4. **Partial credit.** A to-do with sub-items counts the share of its sub-items done (2 of 3 = 0.67), in the done rates
   and the day score.
5. **Streak tile.** A Home tile with the current streaks.

## Non-goals

- Stats about one-off to-dos (added vs done, days to finish, backlog). Offered, not picked.
- Goals and day-note stats. Offered, not picked.
- Storing a template's schedule history or its on/off history.
- Guessing times for ticks made before `completed_at` existed. Old rows keep it null.
- A per-template "Track as habits" switch (deferred by the owner).
- Changing the owner's template (its "no repeat" schedule stays; filling by hand keeps working).

## Anti-goals (a failure even if it works)

- The page and the Home tile disagree about a streak.
- Removing a habit from a day, or archiving a day, counts as a miss (the owner chose that it does not).
- Home gets slow: the tile must stay well inside the 5 second tile timeout.
- Stats figures blur in privacy mode (they are not money: use `num-public`).

## Counting rules (decided)

The owner picked rule **C, "strict, removal excused"**:

- **Habit** = one template item (`checklist_template_items.id`); its days are the `day_items` rows pointing at it.
  Every template's items are habits: the owner chose no "Track as habits" switch per template for now (it can be
  added later if a template used now and then starts collecting misses).
- **Due days.** A habit is due on the days its template's schedule fills: `daily` every day, `weekdays`, `weekends`,
  `days` on those weekdays, and `none` (filled by hand) every day. It is due from the day of its earliest row (the day
  it first landed on a list) up to today, and stops being due from the day (in the user's zone) its item or template is
  deleted or the template is archived. The current schedule is used for the whole history (no history is stored), and
  the on/off switch is ignored (for `none` it is always off; its history is not stored either).
- **A due day is one of:**
  - **done**: a row exists and it is ticked (`completed_on` not null). Credit 1.
  - **partial**: a row exists, not ticked, with some sub-items ticked. Credit = ticked leaf sub-items / all leaf
    sub-items (a leaf is a sub-item with no sub-items of its own).
  - **rest**: the row was removed from that day (`dropped_at`) or the day was archived (`archived_for`), and it is not
    ticked. Excused: left out of the done rate and does not break a streak.
  - **miss**: a row with nothing ticked, or, for a template filled by hand (`none`), no row (the day was never opened
    or filled). Credit 0. A scheduled template's day with no row counts as not due: the fill job stores every day such
    a template is on, so a missing row means it was switched off or archived then (found in the final review: without
    this, restoring an archived template turned its archived days into misses).
  - **Longest streak** in the summary is today's, the same as the Home tile, whatever period is shown.
- **Today** is in progress: it counts once its credit is 1; until then it is left out of rates and does not break the
  current streak.
- **Done rate** for a range = sum of credits / number of counted days (due days in the range up to today, rest days
  left out). Null when no day counts.
- **Current streak** = walking back from today (or from yesterday while today is not done), done days add one, rest
  days and not-due days are skipped, and the first partial or miss stops it. **Best streak** = the longest such run in
  the habit's whole history. A streak needs the to-do ticked; partial credit never extends it.
- **Day score** for a day = sum of credits / number of to-dos counted that day: its own rows (not dropped, not
  archived), plus any one-off carried in from an earlier day and ticked on it (credit 1). A carried one-off is not
  counted on the days it only waited (our call: `dayView` carries every open one-off into every later day, opened or
  not, so counting waiting days would turn unopened days into 0 % and let one forgotten to-do drag every day down;
  one-off follow-through was offered as its own stats and not picked). Partial credit uses the row's current sub-item
  ticks (they are stored per row, not per day). A day with nothing counted (never opened, or everything removed) has no
  score: blank on the heatmap, not 0 %. Today shows its score so far, marked in progress, and is left out of averages.
- **Perfect day** = a day whose score is 1 with at least one to-do.
- **Tick time.** Times come from `completed_at` in the user's time zone, and only ticks made on the row's own day count
  (ticking yesterday's habit this morning says nothing about when it gets done).

## Approaches

- **A. The server computes everything behind one endpoint (picked).** Pure functions in
  `src/server/src/modules/checklist/stats.ts`, like `expenses/analytics/charts.ts`; the stats endpoint and the Home
  tile both call them, so they always agree, and the rules are unit tested without a database.
- **B. The web app computes from raw rows.** Less server code, but the Home tile would need its own copy of the rules,
  and a streak that starts before the range means fetching extra history. Dropped.
- **C. A daily summary table filled by a job.** Fast reads, but ticking a past day makes it stale until the job runs,
  and it needs a migration and a backfill. Too much for this amount of data. Dropped.

## The parts

### Data

- Migration `00xx_checklist_completed_at` (`npm run db:generate -w src/server -- --name=checklist_completed_at`): add
  `day_items.completed_at timestamptz` (nullable, no backfill).
- `patchDayItem` (`src/server/src/modules/checklist/service.ts`) sets `completed_at = now()` whenever `completed_on`
  goes from null to a date (a tick, or the last sub-item ticked), clears it whenever `completed_on` goes back to null,
  and leaves it alone otherwise. Any other path that sets `completed_on` follows the same rule.
- Not exposed in `DayItemView`; only the stats read it.

### Server

- `stats.ts`: pure functions over plain rows (template items with their template's schedule and end dates, the user's
  day rows, today, the range), returning the view below. All dates are `YYYY-MM-DD` strings from `src/shared` helpers;
  "today" is `scope.clock`'s.
- `GET /api/checklist/stats?kind=week|month|year&period=<key>` (period keys from `src/shared/src/periods.ts`:
  `2026-W52`, `2026-12`, `2026`; default the current one). It loads the user's rows through `mine(...)` and answers
  `ChecklistStatsView` (types and zod in `src/shared/src/modules/checklist/`). The streaks need the whole history; that
  is fine at this size (a year of a dozen habits is a few thousand rows).
- Shape (the builder may rename fields):
  - `kind`, `period`, `from`, `to`, `today`
  - `habits[]`: `templateItemId`, `templateId`, `templateName`, `text`, `doneRate`, `currentStreak`, `bestStreak`,
    `usualTime` (`'07:40'`, the median tick time in the range, or null), `cells[]` (week and month: one per day with
    `date`, `state` = `done | partial | rest | miss | not_due | none` (before the habit started or after today),
    `credit`; year: one per ISO week with its done rate)
  - `days[]`: `date`, `score` (null when blank), `inProgress`
  - `summary`: `average`, `previousAverage` (the previous period of the same kind), `perfectDays`, `bestWeekday`,
    `worstWeekday` (ISO 1–7, null without data)
  - `hours`: 24 counts of ticks per hour of the day in the range
- A habit is listed when it had at least one due day in the range, grouped by template (template name order), then by
  item position.
- Home tile `checklist-streak` in `checklist/tiles.ts` (`StreakTile`: `date`, `habits[]` of `text`, `current`, `best`,
  sorted by current streak, then best, then position). It uses the same functions on the same rows.
- `src/server/test/isolation.test.ts` covers the new endpoint like every other.

### Web

- Route `/checklist/stats` (`StatsPage.tsx` in `src/web/src/modules/checklist/stats/`), a third sidebar child
  "Stats" under Checklist after Templates, and on phones a `PAGE_ACTION_CLASS` pill beside the Templates one on the
  Checklist page.
- Week | Month | Year tabs and the period switcher in one row, as on Goals (`?tab=`, `?period=`, `SEGMENTED_CLASS`,
  `PeriodSwitcher`).
- Sections, top to bottom:
  1. **Summary row**: average day score with its change from the previous period, perfect days, best weekday, the
     longest current streak.
  2. **Habits**: one row per habit, grouped by template: name, a strip of cells (done full, partial shaded by its
     credit, rest a distinct quiet mark, miss empty, not due and none blank), done rate, current and best streak, usual
     time. The year view's strip has one cell per week.
  3. **Day score heatmap**: week as 7 cells, month as a calendar (Monday first), year as a 53 × 7 grid; blank days
     blank, today marked in progress.
  4. **When you tick**: 24 hourly bars from `hours`, with an empty state while there are no timed ticks yet ("Tick
     times show from today on" or similar).
- Home tile spec `tiles/StreakTile.tsx`, registered in the module's `tiles`, id added to `TILE_IDS` and
  `CHECKLIST_TILES`; it opens `/checklist/stats`. An empty state when there are no habits says to make a template.
- Every figure gets `num num-public`; every chart gets a hidden `ChartTable`; copy in `messages.ts` in English and
  Azerbaijani (the word list in `docs/superpowers/plans/2026-12-16-accounts-3-azerbaijani.md`); colors only from
  tokens, checked in both themes by `check-contrast.ts`.

## Constraints

- Everything is per user (`Scope`, `mine`); another user's data never shows.
- The module contract, the `public.ts` rule and the tile contract tests (`modules.test.ts`, `contract.test.tsx`) hold.
- Tests stay lean, as the owner wants: one focused unit test file for the counting rules in `stats.ts` (they are the
  real risk), plus fixing whatever existing tests the change breaks. No browser tests.
- Finish with the owner's loop: typecheck, the touched tests, `npm run up`, then `make desktop-install` in the
  background.

## Left to the builder

- Exact field names, file split and query shape, within the rules above.
- The look within the Playground design: tile sizes and tones (the streak tile is a half tile near the today tile,
  order around 35), the cell and heatmap marks, the chart drawing (hand-drawn SVG like Analytics, `src/web/src/lib/chart.ts`).
- Copy, within the style rules (sentence case, typographic apostrophe, the action keeps its name).

## Known limits

- Ticks before this change have no time, so "When you tick" and usual times start empty.
- With offline mode on (it is off until production), a queued tick gets the time it reaches the server.
- A schedule change rewrites which past days were due, since its history is not stored.
