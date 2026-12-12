import {
  addDays,
  EXPENSES_TILES,
  lastDayOfMonth,
  monthOf,
  monthsBack,
  type AnalyticsPace,
  type BillsTile,
  type ChecklistItem,
  type DisplayCurrency,
  type PaceTile,
  type SpentTile,
} from '@board/shared';
import { expensesBetween, listCategoryViews, loadRateBook, type ExpenseRow, type RateBook } from '../money/public';
import type { TileProvider } from '../types';
import { paceChart } from './analytics/charts';
import { toSpendPoints } from './analytics/points';
import { checklistFor } from './months/service';
import { computeLimits } from './limits';

const unpaid = (items: ChecklistItem[]) => items.filter((item) => item.paid === null);

/** The month of `today` against the month before, as Analytics paces it: nothing dated after today counts. */
function currentPace(
  rows: readonly ExpenseRow[],
  rates: RateBook,
  currency: DisplayCurrency,
  today: string,
): AnalyticsPace & { projectedMinor: number } {
  const upToToday = rows.filter((row) => row.date <= today);
  return paceChart(toSpendPoints(upToToday, rates, currency), monthOf(today), today, 'current');
}

const billsTile: TileProvider<BillsTile> = {
  id: EXPENSES_TILES.bills,
  async load({ db }, { today, currency }) {
    const month = monthOf(today);
    const items = await checklistFor(db, month, today);
    const due = unpaid(items);

    // The month ahead only supplies "next": the counts and what is due stay on this month.
    const nextMonth = monthOf(addDays(`${month}-${lastDayOfMonth(month)}`, 1));
    const upcoming = due[0] ?? unpaid(await checklistFor(db, nextMonth, today))[0];

    const rates = await loadRateBook(db);
    return {
      month,
      paid: items.length - due.length,
      total: items.length,
      dueMinor: due.reduce((sum, bill) => sum + rates.convert(bill.amountMinor, bill.currency, currency, today), 0),
      next: upcoming ? { name: upcoming.name, dueDate: upcoming.dueDate, overdue: upcoming.dueDate < today } : null,
    };
  },
};

const paceTile: TileProvider<PaceTile> = {
  id: EXPENSES_TILES.pace,
  async load({ db }, { today, currency }) {
    const rates = await loadRateBook(db);
    const expenses = await expensesBetween(db, `${monthsBack(monthOf(today), 2)[0]}-01`, today);
    const { spentMinor, projectedMinor, thisMonth, lastMonth } = currentPace(expenses, rates, currency, today);
    return { month: monthOf(today), spentMinor, projectedMinor, thisMonth, lastMonth };
  },
};

const spentTile: TileProvider<SpentTile> = {
  id: EXPENSES_TILES.spent,
  async load({ db }, { today, currency }) {
    const month = monthOf(today);
    const rates = await loadRateBook(db);

    // One read covers last month, for the pace, and the whole of this one, for the limits.
    const rows = await expensesBetween(db, `${monthsBack(month, 2)[0]}-01`, `${month}-${lastDayOfMonth(month)}`);
    const { spentMinor, comparedTo, lastMonthToDateMinor } = currentPace(rows, rates, currency, today);
    const limitRows = rows.flatMap(({ categoryId, amountMinor, currency, date }) =>
      categoryId === null || monthOf(date) !== month ? [] : [{ categoryId, amountMinor, currency, date }],
    );

    return {
      month,
      totalMinor: spentMinor,
      comparedTo,
      lastMonthToDateMinor,
      // Like the total, a limit counts spending through today; what is dated later only lowers what is left.
      limits: computeLimits({
        categories: await listCategoryViews(db),
        expenses: limitRows.filter((row) => row.date <= today),
        planned: limitRows.filter((row) => row.date > today),
        unpaidBills: unpaid(await checklistFor(db, month, today)),
        rates,
        today,
      }),
    };
  },
};

export const EXPENSES_TILE_PROVIDERS: readonly TileProvider[] = [billsTile, paceTile, spentTile];
