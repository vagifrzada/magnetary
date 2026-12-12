import { lastDayOfMonth, monthsBack, monthOf, roundHalfAwayFromZero, type PaceTile } from '@magnetary/shared';

/** Running totals per day of `month`: entry i is what was spent through day i + 1. Days after `lastDay` are left out. */
function runningTotals(
  points: readonly { date: string; minor: number }[],
  month: string,
  days: number,
  lastDay: number,
): number[] {
  const perDay = Array.from({ length: days }, () => 0);
  for (const { date, minor } of points) {
    const day = Number(date.slice(8));
    if (monthOf(date) === month && day <= lastDay) perDay[day - 1]! += minor;
  }
  let total = 0;
  return perDay.map((minor) => (total += minor));
}

/**
 * The month of `today` against the month before: running totals per day (this month up to today, last month in full)
 * and the month's total if spending keeps this pace. `points` are expenses already in the display currency.
 */
export function spendingPace(points: readonly { date: string; minor: number }[], today: string): PaceTile {
  const month = monthOf(today);
  const dayOfMonth = Number(today.slice(8));
  const previous = monthsBack(month, 2)[0]!;
  const previousDays = lastDayOfMonth(previous);

  const thisMonth = runningTotals(points, month, dayOfMonth, dayOfMonth);
  const spentMinor = thisMonth[dayOfMonth - 1]!;
  return {
    month,
    spentMinor,
    projectedMinor: roundHalfAwayFromZero((spentMinor * lastDayOfMonth(month)) / dayOfMonth),
    thisMonth,
    lastMonth: runningTotals(points, previous, previousDays, previousDays),
  };
}
