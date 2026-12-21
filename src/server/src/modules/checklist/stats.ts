import {
  addDays,
  isoWeekday,
  occurrenceIn,
  periodEnd,
  periodKey,
  periodStart,
  previousPeriod,
  type ChecklistStatsView,
  type DaySchedule,
  type DayScore,
  type HabitDayCell,
  type HabitStats,
  type HabitWeekCell,
  type StatsKind,
  type StatsSummary,
  type StreakTile,
  type SubItemView,
} from '@magnetary/shared';

// The counting rules of the checklist stats (docs/superpowers/specs/2026-12-21-checklist-stats-design.md), as pure
// functions over plain rows, so the stats page and the Home streak tile always agree.

/** `endsOn`: the first day (in the user's zone) it no longer counts: archived or deleted; null while in use. */
export type StatsTemplate = { id: string; name: string; schedule: DaySchedule; endsOn: string | null };
export type StatsHabit = { id: string; templateId: string; text: string; position: number; endsOn: string | null };
/** One `day_items` row; `tickedDay` and `tickedMinute` are `completed_at` read in the user's zone. */
export type StatsRow = {
  createdFor: string;
  completedOn: string | null;
  templateItemId: string | null;
  dropped: boolean;
  archived: boolean;
  subItems: SubItemView[];
  tickedDay: string | null;
  tickedMinute: number | null;
};
export type StatsInput = { templates: StatsTemplate[]; habits: StatsHabit[]; rows: StatsRow[]; today: string };

type Habit = {
  habit: StatsHabit;
  template: StatsTemplate;
  /** The day it first landed on a list. */
  start: string;
  /** The first day it no longer counts, null while in use. */
  ends: string | null;
  byDay: Map<string, StatsRow>;
  rows: StatsRow[];
};

const isLive = (row: StatsRow) => !row.dropped && !row.archived;

function leaves(items: readonly SubItemView[]): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const item of items) {
    if (item.subItems?.length) {
      const inner = leaves(item.subItems);
      done += inner.done;
      total += inner.total;
    } else {
      total += 1;
      if (item.done) done += 1;
    }
  }
  return { done, total };
}

/**
 * What a row earns on `day`: 1 when ticked that day, or a template to-do ticked at all (it never carries); 0 for a
 * one-off ticked on another day; otherwise the share of its leaf sub-items ticked.
 */
export function creditOf(row: StatsRow, day: string): number {
  if (row.completedOn === day) return 1;
  if (row.completedOn !== null) return row.templateItemId === null ? 0 : 1;
  const { done, total } = leaves(row.subItems);
  return total === 0 ? 0 : done / total;
}

function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

const earliest = (a: string | null, b: string | null) => (a === null ? b : b === null || a < b ? a : b);

/** The habits that ever landed on a list, by template name, then position. */
function habitsOf({ templates, habits, rows }: StatsInput): Habit[] {
  const templateById = new Map(templates.map((template) => [template.id, template]));
  const rowsByHabit = new Map<string, StatsRow[]>();
  for (const row of rows) {
    if (row.templateItemId === null) continue;
    const list = rowsByHabit.get(row.templateItemId) ?? [];
    list.push(row);
    rowsByHabit.set(row.templateItemId, list);
  }
  const result: Habit[] = [];
  for (const habit of habits) {
    const template = templateById.get(habit.templateId);
    const own = rowsByHabit.get(habit.id);
    if (!template || !own?.length) continue;
    result.push({
      habit,
      template,
      start: own.reduce((min, row) => (row.createdFor < min ? row.createdFor : min), own[0]!.createdFor),
      ends: earliest(habit.endsOn, template.endsOn),
      byDay: new Map(own.map((row) => [row.createdFor, row])),
      rows: own,
    });
  }
  return result.sort(
    (a, b) =>
      a.template.name.localeCompare(b.template.name) ||
      a.template.id.localeCompare(b.template.id) ||
      a.habit.position - b.habit.position,
  );
}

/**
 * How a habit did on `day`: a row on the day or its schedule makes it due; removal or archiving excuses it. A template
 * filled by hand (`none`) is due every day, so a day without its row is a miss. A scheduled one is filled by the job on
 * every day it is on, so a scheduled day without a row is one it was not filling (switched off, archived, or not on
 * this schedule yet): not due, as no on/off or archive history is stored.
 */
function cellOf(h: Habit, day: string, today: string): HabitDayCell {
  if (day < h.start || day > today || (h.ends !== null && day >= h.ends)) return { date: day, state: 'none', credit: 0 };
  const row = h.byDay.get(day);
  const { schedule } = h.template;
  if (!row && schedule.kind !== 'none' && day !== today) return { date: day, state: 'not_due', credit: 0 };
  const scheduled = schedule.kind === 'none' || occurrenceIn(schedule, day) !== null;
  if (!row && !scheduled) return { date: day, state: 'not_due', credit: 0 };
  const credit = row ? creditOf(row, day) : 0;
  if (credit === 1) return { date: day, state: 'done', credit };
  if (day === today) return { date: day, state: 'pending', credit };
  if (row && !isLive(row)) return { date: day, state: 'rest', credit: 0 };
  return { date: day, state: credit > 0 ? 'partial' : 'miss', credit };
}

const counts = (cell: HabitDayCell) => cell.state === 'done' || cell.state === 'partial' || cell.state === 'miss';

function rateOf(cells: readonly HabitDayCell[]): number | null {
  const counted = cells.filter(counts);
  return counted.length === 0 ? null : counted.reduce((sum, cell) => sum + cell.credit, 0) / counted.length;
}

/** Done days in a row back from today (today only once done); rest and not-due days are skipped. */
function currentStreak(h: Habit, today: string): number {
  let streak = 0;
  for (let day = today; day >= h.start; day = addDays(day, -1)) {
    const { state } = cellOf(h, day, today);
    if (state === 'done') streak += 1;
    else if (state !== 'rest' && state !== 'not_due' && state !== 'pending') break;
  }
  return streak;
}

function bestStreak(h: Habit, today: string): number {
  let run = 0;
  let best = 0;
  for (const day of h.start <= today ? eachDay(h.start, today) : []) {
    const { state } = cellOf(h, day, today);
    if (state === 'done') best = Math.max(best, ++run);
    else if (state !== 'rest' && state !== 'not_due' && state !== 'pending') run = 0;
  }
  return best;
}

/** Ticks made on the day they count for, with `completedOn` in the range. */
function tickMinutes(rows: readonly StatsRow[], from: string, to: string): number[] {
  return rows
    .filter(
      (row) =>
        row.completedOn !== null &&
        row.completedOn >= from &&
        row.completedOn <= to &&
        row.tickedDay === row.completedOn &&
        row.tickedMinute !== null,
    )
    .map((row) => row.tickedMinute!);
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)]!;
}

function weekCells(h: Habit, from: string, to: string, today: string): HabitWeekCell[] {
  const weeks = new Map<string, HabitDayCell[]>();
  for (const day of eachDay(from, to)) {
    const key = periodKey('week', day);
    const cells = weeks.get(key) ?? [];
    cells.push(cellOf(h, day, today));
    weeks.set(key, cells);
  }
  return [...weeks].map(([week, cells]) => ({ week, rate: rateOf(cells) }));
}

/** Each day's share done: its own live rows by credit, plus one-offs carried in and ticked on it (at 1). */
function dayScores(rows: readonly StatsRow[], from: string, to: string, today: string): DayScore[] {
  const own = new Map<string, StatsRow[]>();
  const carriedTicks = new Map<string, number>();
  for (const row of rows) {
    if (!isLive(row)) continue;
    const list = own.get(row.createdFor) ?? [];
    list.push(row);
    own.set(row.createdFor, list);
    if (row.templateItemId === null && row.completedOn !== null && row.completedOn > row.createdFor) {
      carriedTicks.set(row.completedOn, (carriedTicks.get(row.completedOn) ?? 0) + 1);
    }
  }
  return eachDay(from, to).map((date) => {
    const inProgress = date === today;
    if (date > today) return { date, score: null, inProgress };
    const list = own.get(date) ?? [];
    const carried = carriedTicks.get(date) ?? 0;
    const count = list.length + carried;
    const sum = list.reduce((total, row) => total + creditOf(row, date), 0) + carried;
    return { date, score: count === 0 ? null : sum / count, inProgress };
  });
}

function averageOf(days: readonly DayScore[], today: string): number | null {
  const scored = days.filter((day) => day.date < today && day.score !== null);
  return scored.length === 0 ? null : scored.reduce((sum, day) => sum + day.score!, 0) / scored.length;
}

function weekdays(days: readonly DayScore[], today: string): Pick<StatsSummary, 'bestWeekday' | 'worstWeekday'> {
  const totals = new Map<number, { sum: number; n: number }>();
  for (const day of days) {
    if (day.date >= today || day.score === null) continue;
    const weekday = isoWeekday(day.date);
    const total = totals.get(weekday) ?? { sum: 0, n: 0 };
    totals.set(weekday, { sum: total.sum + day.score, n: total.n + 1 });
  }
  if (totals.size < 2) return { bestWeekday: null, worstWeekday: null };
  let best: [number, number] | null = null;
  let worst: [number, number] | null = null;
  for (const weekday of [1, 2, 3, 4, 5, 6, 7]) {
    const total = totals.get(weekday);
    if (!total) continue;
    const mean = total.sum / total.n;
    if (best === null || mean > best[1]) best = [weekday, mean];
    if (worst === null || mean < worst[1]) worst = [weekday, mean];
  }
  return { bestWeekday: best![0], worstWeekday: worst![0] };
}

/** The stats of one week, month or year; `period` must be a key of `kind` (the route checks it). */
export function checklistStats(input: StatsInput, kind: StatsKind, period: string): ChecklistStatsView {
  const { today, rows } = input;
  const from = periodStart(kind, period);
  const to = periodEnd(kind, period);
  const last = to < today ? to : today;

  const habits: HabitStats[] = habitsOf(input)
    .filter((h) => h.start <= last && (h.ends === null || h.ends > from))
    .map((h) => ({ h, cells: eachDay(from, to).map((day) => cellOf(h, day, today)) }))
    // A habit no longer in use is only noise in a period where none of its days counted.
    .filter(({ h, cells }) => h.ends === null || h.ends > today || cells.some(counts))
    .map(({ h, cells }) => {
      return {
        templateItemId: h.habit.id,
        templateId: h.template.id,
        templateName: h.template.name,
        text: h.habit.text,
        doneRate: rateOf(cells),
        currentStreak: currentStreak(h, today),
        bestStreak: bestStreak(h, today),
        usualMinute: median(tickMinutes(h.rows, from, to)),
        days: kind === 'year' ? [] : cells,
        weeks: kind === 'year' ? weekCells(h, from, to, today) : [],
      };
    });

  const days = dayScores(rows, from, to, today);
  const previous = previousPeriod(kind, period);
  const previousDays = dayScores(rows, periodStart(kind, previous), periodEnd(kind, previous), today);
  const hours = Array.from({ length: 24 }, () => 0);
  for (const minute of tickMinutes(rows, from, to)) hours[Math.floor(minute / 60)]! += 1;

  return {
    kind,
    period,
    from,
    to,
    today,
    habits,
    days,
    summary: {
      average: averageOf(days, today),
      previousAverage: averageOf(previousDays, today),
      perfectDays: days.filter((day) => day.date <= today && day.score === 1).length,
      ...weekdays(days, today),
      // Today's streaks, as the Home tile has them, whatever period is shown.
      longestStreak: streakTile(input).habits.reduce((max, h) => Math.max(max, h.current), 0),
    },
    hours,
  };
}

/** The Home tile: the habits still in use, the longest current streak first. */
export function streakTile(input: StatsInput): StreakTile {
  const { today } = input;
  const habits = habitsOf(input)
    .filter((h) => h.start <= today && (h.ends === null || h.ends > today))
    .map((h) => ({ templateItemId: h.habit.id, text: h.habit.text, current: currentStreak(h, today), best: bestStreak(h, today) }));
  // A stable sort keeps the template and position order among equal streaks.
  habits.sort((a, b) => b.current - a.current || b.best - a.best);
  return { date: today, habits };
}
