import type { AnalyticsMonth } from '@board/shared';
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
