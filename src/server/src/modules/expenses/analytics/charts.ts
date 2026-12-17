import {
  isoWeekday,
  lastDayOfMonth,
  monthOf,
  monthsBack,
  roundHalfAwayFromZero,
  sameDayLastMonth,
  WEEKDAYS,
  type AnalyticsCalendar,
  type AnalyticsCategory,
  type AnalyticsExpense,
  type AnalyticsIncomeMonth,
  type AnalyticsMonth,
  type AnalyticsPace,
  type CategoryView,
  type Weekday,
} from '@magnetary/shared';
import type { RateBook } from '../../money/public';
import { computeLimits } from '../limits';
import { spendingPace } from '../pace';
import type { SpendPoint } from './points';

// Pure chart builders. The service hands each one the points it needs; `inMonth` are the month's points up to `asOf`.

function sum(points: readonly SpendPoint[]): number {
  return points.reduce((total, point) => total + point.minor, 0);
}

/**
 * The month against the month before: running totals per day, and last month up to the same day (the whole of it for
 * a past month, whose `asOf` is its last day). `points` cover this month and the one before; the projection is the
 * current month's only.
 */
export function paceChart(
  points: readonly SpendPoint[],
  month: string,
  asOf: string,
  state: 'current',
): AnalyticsPace & { projectedMinor: number };
export function paceChart(
  points: readonly SpendPoint[],
  month: string,
  asOf: string,
  state: 'past' | 'current',
): AnalyticsPace;
export function paceChart(
  points: readonly SpendPoint[],
  month: string,
  asOf: string,
  state: 'past' | 'current',
): AnalyticsPace {
  if (monthOf(asOf) !== month) throw new Error(`paceChart: ${asOf} is not in ${month}`);
  const { spentMinor, thisMonth, lastMonth, projectedMinor } = spendingPace(points, asOf);
  const previous = monthsBack(month, 2)[0]!;
  const comparedTo = state === 'current' ? sameDayLastMonth(asOf) : `${previous}-${lastDayOfMonth(previous)}`;
  return {
    spentMinor,
    thisMonth,
    lastMonth,
    comparedTo,
    lastMonthToDateMinor: sum(points.filter((p) => monthOf(p.date) === previous && p.date <= comparedTo)),
    projectedMinor: state === 'current' ? projectedMinor : null,
  };
}

/** Orders strings by code point, so ids sort the same everywhere. */
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Spending by category, largest first (ties by name); a category with a limit is `over` once it reaches it. */
export function categoryChart(
  inMonth: readonly SpendPoint[],
  categories: readonly CategoryView[],
  rates: RateBook,
  asOf: string,
): AnalyticsCategory[] {
  const names = new Map(categories.map((category) => [category.id, category.name]));
  const over = new Set(
    computeLimits({
      categories: [...categories],
      expenses: inMonth.flatMap((p) =>
        p.categoryId === null
          ? []
          : [{ categoryId: p.categoryId, amountMinor: p.amountMinor, currency: p.currency, date: p.date }],
      ),
      unpaidBills: [],
      rates,
      today: asOf,
    })
      .filter((limit) => limit.state === 'over')
      .map((limit) => limit.categoryId),
  );

  const spent = new Map<string | null, number>();
  for (const point of inMonth) spent.set(point.categoryId, (spent.get(point.categoryId) ?? 0) + point.minor);
  return [...spent]
    .filter(([, spentMinor]) => spentMinor > 0)
    .map(([categoryId, spentMinor]) => ({
      categoryId,
      name: (categoryId !== null && names.get(categoryId)) || 'Uncategorized',
      spentMinor,
      over: categoryId !== null && over.has(categoryId),
    }))
    .sort((a, b) => b.spentMinor - a.spentMinor || a.name.localeCompare(b.name));
}

/** One total per month of `months`, in that order. */
export function monthsChart(points: readonly SpendPoint[], months: readonly string[]): AnalyticsMonth[] {
  return months.map((month) => ({ month, spentMinor: sum(points.filter((p) => p.date.startsWith(month))) }));
}

/** A total per day of `month` through `asOf`, and the weekday that costs most on average over those days. */
export function calendarChart(inMonth: readonly SpendPoint[], month: string, asOf: string): AnalyticsCalendar {
  const length = Number(asOf.slice(8, 10));
  const days = Array.from({ length }, () => 0);
  for (const point of inMonth) {
    if (!point.date.startsWith(month)) continue;
    const day = Number(point.date.slice(8, 10));
    if (day <= length) days[day - 1] += point.minor;
  }

  const totals = new Map<Weekday, { minor: number; count: number }>();
  days.forEach((minor, i) => {
    const weekday = isoWeekday(`${month}-${String(i + 1).padStart(2, '0')}`) as Weekday;
    const entry = totals.get(weekday) ?? { minor: 0, count: 0 };
    totals.set(weekday, { minor: entry.minor + minor, count: entry.count + 1 });
  });
  // The highest average wins; comparing minor × count keeps the tie exact, and a tie goes to the earlier weekday.
  let best: { weekday: Weekday; minor: number; count: number } | null = null;
  for (const weekday of WEEKDAYS) {
    const entry = totals.get(weekday);
    if (!entry || entry.minor === 0) continue;
    if (best === null || entry.minor * best.count > best.minor * entry.count) best = { weekday, ...entry };
  }
  const costliest = best && { weekday: best.weekday, averageMinor: roundHalfAwayFromZero(best.minor / best.count) };
  return { days, costliest };
}

/** What the month's bill payments cost, and everything else. */
export function billsSplit(inMonth: readonly SpendPoint[]): { billsMinor: number; otherMinor: number } {
  const billsMinor = sum(inMonth.filter((p) => p.monthBillId !== null));
  return { billsMinor, otherMinor: sum(inMonth) - billsMinor };
}

/** Income beside spending for each month of `months`; income arrives already in the display currency. */
export function incomeChart(
  points: readonly SpendPoint[],
  income: readonly { date: string; minor: number }[],
  months: readonly string[],
): AnalyticsIncomeMonth[] {
  return monthsChart(points, months).map(({ month, spentMinor }) => ({
    month,
    incomeMinor: income.filter((row) => row.date.startsWith(month)).reduce((total, row) => total + row.minor, 0),
    spentMinor,
  }));
}

/** The `count` largest expenses: larger first, then the later date, then the smaller id. */
export function biggestExpenses(
  inMonth: readonly SpendPoint[],
  categoryNames: ReadonlyMap<string, string>,
  accountNames: ReadonlyMap<string, string>,
  count = 5,
): AnalyticsExpense[] {
  return [...inMonth]
    .sort((a, b) => b.minor - a.minor || compare(b.date, a.date) || compare(a.id, b.id))
    .slice(0, count)
    .map((point) => {
      const categoryName = point.categoryId === null ? null : (categoryNames.get(point.categoryId) ?? null);
      return {
        transactionId: point.id,
        title: point.note.trim() || categoryName || 'Expense',
        categoryName,
        date: point.date,
        accountName: accountNames.get(point.accountId) ?? '',
        amountMinor: point.minor,
        nativeMinor: point.amountMinor,
        nativeCurrency: point.currency,
      };
    });
}
