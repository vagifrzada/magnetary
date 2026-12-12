import {
  formatMoney,
  roundHalfAwayFromZero,
  type AnalyticsCalendar,
  type AnalyticsIncomeMonth,
  type AnalyticsMonth,
  type DisplayCurrency,
} from '@magnetary/shared';
import { formatDay, formatMonthName } from '../../../lib/format';

/** How this month compares with last month by the same day: a rounded percent, or the same when it rounds to none. */
export function comparisonLabel(spentMinor: number, lastMonthToDateMinor: number, comparedTo: string): string | null {
  if (lastMonthToDateMinor === 0) return null;
  const by = formatDay(comparedTo);
  const percent = Math.round((Math.abs(spentMinor - lastMonthToDateMinor) * 100) / lastMonthToDateMinor);
  if (percent === 0) return `The same as by ${by}`;
  return `${percent}% ${spentMinor < lastMonthToDateMinor ? 'less' : 'more'} than by ${by}`;
}

/** The month with the most spending, the later one on a tie; null when nothing was spent in any. */
export function mostExpensiveSentence(months: AnalyticsMonth[]): string | null {
  let top: AnalyticsMonth | null = null;
  for (const month of months) if (month.spentMinor > 0 && month.spentMinor >= (top?.spentMinor ?? 0)) top = month;
  return top === null ? null : `${formatMonthName(top.month)} was your most expensive month of these six.`;
}

export function nothingSpent(month: string, state: 'past' | 'current'): string {
  return state === 'current'
    ? `Nothing spent in ${formatMonthName(month)} yet.`
    : `Nothing was spent in ${formatMonthName(month)}.`;
}

const WEEKDAYS = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'] as const;

/** The weekday that costs the most, on average; null when no day cost anything. */
export function costliestSentence(costliest: AnalyticsCalendar['costliest'], currency: DisplayCurrency): string | null {
  if (costliest === null) return null;
  return `${WEEKDAYS[costliest.weekday - 1]} cost you the most, about ${formatMoney(costliest.averageMinor, currency)} each.`;
}

/** The share of income kept, as a rounded percent: negative when more was spent than came in. */
const keptShare = ({ incomeMinor, spentMinor }: AnalyticsIncomeMonth) =>
  roundHalfAwayFromZero(((incomeMinor - spentMinor) * 100) / incomeMinor);

/**
 * What the last month kept of its income, against the first earlier month that had any. Null when no month has income
 * or spending.
 */
export function keptSentence(months: AnalyticsIncomeMonth[]): string | null {
  const last = months.at(-1);
  if (last === undefined || months.every((month) => month.incomeMinor === 0 && month.spentMinor === 0)) return null;
  const name = formatMonthName(last.month);
  if (last.incomeMinor === 0) return `No income recorded in ${name}.`;

  const share = keptShare(last);
  if (share < 0) return `You spent ${-share}% more than ${name}’s income.`;
  const kept = `You kept ${share}% of ${name}’s income`;
  const earlier = months.slice(0, -1).find((month) => month.incomeMinor > 0);
  if (earlier === undefined) return `${kept}.`;
  const before = keptShare(earlier);
  const since = formatMonthName(earlier.month);
  if (share === before) return `${kept}, the same as in ${since}.`;
  return `${kept}, ${share < before ? 'down' : 'up'} from ${before}% in ${since}.`;
}
