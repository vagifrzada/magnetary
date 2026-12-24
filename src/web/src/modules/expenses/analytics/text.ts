import {
  formatMoney,
  roundHalfAwayFromZero,
  type AnalyticsCalendar,
  type AnalyticsIncomeMonth,
  type AnalyticsMonth,
  type DisplayCurrency,
} from '@magnetary/shared';
import { formatDay, formatMonthName } from '../../../lib/format';
import { tr } from '../../../lib/i18n';
import { messages } from './messages';

/** How this month compares with last month by the same day: a rounded percent, or the same when it rounds to none. */
export function comparisonLabel(spentMinor: number, lastMonthToDateMinor: number, comparedTo: string): string | null {
  if (lastMonthToDateMinor === 0) return null;
  const t = tr(messages);
  const by = formatDay(comparedTo);
  const percent = Math.round((Math.abs(spentMinor - lastMonthToDateMinor) * 100) / lastMonthToDateMinor);
  if (percent === 0) return t.sameAs(by);
  return spentMinor < lastMonthToDateMinor ? t.lessThan(percent, by) : t.moreThan(percent, by);
}

/** The month with the most spending, the later one on a tie; null when nothing was spent in any. */
export function mostExpensiveSentence(months: AnalyticsMonth[]): string | null {
  let top: AnalyticsMonth | null = null;
  for (const month of months) if (month.spentMinor > 0 && month.spentMinor >= (top?.spentMinor ?? 0)) top = month;
  return top === null ? null : tr(messages).mostExpensive(formatMonthName(top.month));
}

export function nothingSpent(month: string, state: 'past' | 'current'): string {
  const t = tr(messages);
  return state === 'current' ? t.nothingSpentYet(formatMonthName(month)) : t.nothingSpentIn(formatMonthName(month));
}

/** The weekday that costs the most, on average; null when no day cost anything. */
export function costliestSentence(costliest: AnalyticsCalendar['costliest'], currency: DisplayCurrency): string | null {
  if (costliest === null) return null;
  const t = tr(messages);
  return t.costliest(t.weekdays[costliest.weekday - 1]!, formatMoney(costliest.averageMinor, currency));
}

/** The share of income kept, as a rounded percent: negative when more was spent than came in. */
const keptShare = ({ incomeMinor, spentMinor }: AnalyticsIncomeMonth) =>
  roundHalfAwayFromZero(((incomeMinor - spentMinor) * 100) / incomeMinor);

/**
 * What the last month kept of its income, against the first earlier month that had any. The current month is only "so
 * far", with no comparison, as a part of a month says nothing beside a whole one. Null when no month has income or
 * spending.
 */
export function keptSentence(months: AnalyticsIncomeMonth[], state: 'past' | 'current'): string | null {
  const last = months.at(-1);
  if (last === undefined || months.every((month) => month.incomeMinor === 0 && month.spentMinor === 0)) return null;
  const t = tr(messages);
  const name = formatMonthName(last.month);
  if (last.incomeMinor === 0) return state === 'current' ? t.noIncomeYet(name) : t.noIncomeRecorded(name);

  const share = keptShare(last);
  if (state === 'current') return share < 0 ? t.spentMoreSoFar(-share, name) : t.keptSoFar(share, name);
  if (share < 0) return t.spentMoreThanIncome(-share, name);
  const earlier = months.slice(0, -1).find((month) => month.incomeMinor > 0);
  if (earlier === undefined) return t.keptOnly(share, name);
  const before = keptShare(earlier);
  const since = formatMonthName(earlier.month);
  if (share === before) return t.keptSame(share, name, since);
  return share < before ? t.keptDown(share, name, before, since) : t.keptUp(share, name, before, since);
}
