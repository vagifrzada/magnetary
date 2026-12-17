import { lastDayOfMonth, monthOf, monthsBack, type AnalyticsView, type DisplayCurrency } from '@magnetary/shared';
import { HttpError } from '../../../errors';
import type { Scope } from '../../scope';
import { accountNames, expensesBetween, incomeBetween, listCategoryViews, loadRateBook } from '../../money/public';
import {
  billsSplit,
  biggestExpenses,
  calendarChart,
  categoryChart,
  incomeChart,
  monthsChart,
  paceChart,
} from './charts';
import { toSpendPoints } from './points';

/**
 * Every analytics chart for `month` in `currency`. The month counts through `asOf`: `today` for the current month, its
 * last day for a past one, so a row dated later is in no chart until its day. Months after the current one are refused.
 */
export async function analyticsFor(
  scope: Scope,
  month: string,
  today: string,
  currency: DisplayCurrency,
): Promise<AnalyticsView> {
  const current = monthOf(today);
  if (month > current) throw new HttpError(400, 'month_in_future');
  const state = month === current ? 'current' : 'past';
  const asOf = state === 'current' ? today : `${month}-${lastDayOfMonth(month)}`;

  // The three months of income end before the current month, whose income is still coming in.
  const months = monthsBack(month, 6);
  const incomeMonths = monthsBack(state === 'current' ? months[4]! : month, 3);

  const rates = await loadRateBook(scope.db);
  const points = toSpendPoints(await expensesBetween(scope, `${months[0]}-01`, asOf), rates, currency);
  const income = (
    await incomeBetween(scope, `${incomeMonths[0]}-01`, `${incomeMonths[2]}-${lastDayOfMonth(incomeMonths[2]!)}`)
  ).map((row) => ({
    date: row.date,
    minor: rates.convert(row.amountMinor, row.currency, currency, row.date),
  }));
  const categories = await listCategoryViews(scope);

  const inMonth = points.filter((point) => monthOf(point.date) === month);
  return {
    month,
    currency,
    state,
    asOf,
    pace: paceChart(points, month, asOf, state),
    categories: categoryChart(inMonth, categories, rates, asOf),
    months: monthsChart(points, months),
    calendar: calendarChart(inMonth, month, asOf),
    bills: billsSplit(inMonth),
    income: incomeChart(points, income, incomeMonths),
    biggest: biggestExpenses(
      inMonth,
      new Map(categories.map((category) => [category.id, category.name])),
      await accountNames(scope),
    ),
  };
}
