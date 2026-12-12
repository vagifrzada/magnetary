import { isoWeekday, lastDayOfMonth, type AnalyticsCategory } from '@board/shared';

type PaceSeries = { thisMonth: number[]; lastMonth: number[]; daysInMonth: number; projectedMinor: number | null };

/**
 * x: day d of a common axis 1…max(daysInMonth, lastMonth.length) over [0, width]; y: value over [0, max of every value
 * and the projection] onto [height, 0] (all at height when that max is 0). Points 'x,y', rounded to integers.
 */
export function paceGeometry(
  series: PaceSeries,
  { width, height }: { width: number; height: number },
): { thisMonth: string; lastMonth: string; projection: string | null; last: { x: number; y: number } | null } {
  const { thisMonth, lastMonth, daysInMonth, projectedMinor } = series;
  const days = Math.max(daysInMonth, lastMonth.length);
  const high = Math.max(0, ...thisMonth, ...lastMonth, projectedMinor ?? 0);
  const x = (day: number) => Math.round(days > 1 ? ((day - 1) / (days - 1)) * width : 0);
  const y = (minor: number) => Math.round(high === 0 ? height : height - (minor / high) * height);
  const points = (values: number[]) => values.map((minor, i) => ({ x: x(i + 1), y: y(minor) }));
  const text = (line: { x: number; y: number }[]) => line.map((point) => `${point.x},${point.y}`).join(' ');

  const current = points(thisMonth);
  const last = current.at(-1) ?? null;
  const projection =
    last !== null && projectedMinor !== null ? text([last, { x: x(daysInMonth), y: y(projectedMinor) }]) : null;
  return { thisMonth: text(current), lastMonth: text(points(lastMonth)), projection, last };
}

/** One stroke-dasharray slice per value: dash = value / total × circumference, offset = −(the dashes before it). */
export function donutSlices(values: readonly number[], circumference: number): { dash: number; offset: number }[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total === 0) return [];
  let before = 0;
  return values.map((value) => {
    const dash = (value / total) * circumference;
    const slice = { dash, offset: 0 - before };
    before += dash;
    return slice;
  });
}

/**
 * At most `slots` slices: over-limit categories keep theirs, the largest others fill the rest but one, and the remaining
 * ones sum into { categoryId: null, name: 'Other categories', over: false } last (the seeded `Other` category is a
 * category like any other). Rows are keyed by position, since two can have a null categoryId.
 */
export function foldCategories(categories: readonly AnalyticsCategory[], slots = 7): AnalyticsCategory[] {
  if (categories.length <= slots) return [...categories];
  const room = slots - 1;
  const kept = new Set<AnalyticsCategory>();
  for (const category of categories) if (category.over && kept.size < room) kept.add(category);
  for (const category of categories) if (kept.size < room) kept.add(category);

  const folded = categories.filter((category) => !kept.has(category));
  const other: AnalyticsCategory = {
    categoryId: null,
    name: 'Other categories',
    spentMinor: folded.reduce((sum, category) => sum + category.spentMinor, 0),
    over: false,
  };
  return [...categories.filter((category) => kept.has(category)), other];
}

/** Each value as a height out of `height`, the largest filling it; all 0 when every value is. */
export function barHeights(values: readonly number[], height: number): number[] {
  const high = Math.max(0, ...values);
  return values.map((value) => (high === 0 ? 0 : (value / high) * height));
}

/** `tenths` of a unit as text: '3', '2.9'. */
function fromTenths(tenths: number): string {
  return tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1);
}

/**
 * The major amount, no currency: whole under 1,000 ('840'); '2.9k', '3k' under a million; '1.2M' above. Rounded half
 * away from zero, '.0' dropped.
 */
export function compactAmount(minor: number): string {
  const whole = Math.round(minor / 100);
  if (whole < 1000) return String(whole);
  const thousands = Math.round(minor / 10_000);
  if (thousands < 10_000) return `${fromTenths(thousands)}k`;
  return `${fromTenths(Math.round(minor / 10_000_000))}M`;
}

export type CalendarLevel = 0 | 1 | 2 | 3 | 4 | 'future';

/**
 * The month as a calendar: `blanks` cells before the 1st (Monday first), then a cell per day. A day past `days.length`
 * is 'future', 0 spent is level 0, and anything else is ceil(4 × spent / the dearest day), so any spending shows.
 */
export function calendarCells(
  month: string,
  days: readonly number[],
): { blanks: number; cells: { day: number; minor: number | null; level: CalendarLevel }[] } {
  const high = Math.max(0, ...days);
  const cells = Array.from({ length: lastDayOfMonth(month) }, (_, i) => {
    const minor = days[i] ?? null;
    if (minor === null) return { day: i + 1, minor, level: 'future' as const };
    return { day: i + 1, minor, level: minor === 0 ? (0 as const) : (Math.ceil((4 * minor) / high) as 1 | 2 | 3 | 4) };
  });
  return { blanks: isoWeekday(`${month}-01`) - 1, cells };
}
