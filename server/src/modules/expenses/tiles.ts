import {
  addDays,
  EXPENSES_TILES,
  lastDayOfMonth,
  monthOf,
  monthsBack,
  type AnalyticsPace,
  type BillsTile,
  type DisplayCurrency,
  type MonthBillView,
  type PaceTile,
  type SpentTile,
} from '@magnetary/shared';
import { and, isNull } from 'drizzle-orm';
import { expensesBetween, listCategoryViews, loadRateBook, type ExpenseRow, type RateBook } from '../money/public';
import { mine, type Scope } from '../scope';
import type { TileProvider } from '../types';
import { paceChart } from './analytics/charts';
import { toSpendPoints } from './analytics/points';
import { computeLimits } from './limits';
import { monthFor } from './months/service';
import { bills, monthBills } from './schema';

const unpaid = (items: MonthBillView[]) => items.filter((item) => item.paid === null);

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

/**
 * Whether any bill is not archived, or any stored month row is not dropped. A bill archived after its row was stored
 * still counts through that row, and so does a one-off.
 */
async function anyBill(scope: Scope): Promise<boolean> {
  const { db } = scope;
  const [bill] = await db
    .select({ id: bills.id })
    .from(bills)
    .where(and(mine(bills, scope), isNull(bills.archivedAt)))
    .limit(1);
  if (bill) return true;
  const [row] = await db
    .select({ id: monthBills.id })
    .from(monthBills)
    .where(and(mine(monthBills, scope), isNull(monthBills.droppedAt)))
    .limit(1);
  return row !== undefined;
}

const billsTile: TileProvider<BillsTile> = {
  id: EXPENSES_TILES.bills,
  async load({ db }, { today, currency, scope }) {
    const month = monthOf(today);
    const { bills: items } = await monthFor(scope, month, today);
    const due = unpaid(items);

    // The month ahead only supplies "next": the counts and what is due stay on this month.
    const nextMonth = monthOf(addDays(`${month}-${lastDayOfMonth(month)}`, 1));
    const upcoming = due[0] ?? unpaid((await monthFor(scope, nextMonth, today)).bills)[0];

    const rates = await loadRateBook(db);
    return {
      month,
      paid: items.length - due.length,
      total: items.length,
      hasBills: await anyBill(scope),
      // A bill without an amount adds nothing until it is paid.
      dueMinor: due.reduce(
        (sum, bill) =>
          sum + (bill.amountMinor === null ? 0 : rates.convert(bill.amountMinor, bill.currency, currency, today)),
        0,
      ),
      next: upcoming ? { name: upcoming.name, dueDate: upcoming.dueDate, overdue: upcoming.dueDate < today } : null,
    };
  },
};

const paceTile: TileProvider<PaceTile> = {
  id: EXPENSES_TILES.pace,
  async load({ db }, { today, currency, scope }) {
    const rates = await loadRateBook(db);
    const expenses = await expensesBetween(scope, `${monthsBack(monthOf(today), 2)[0]}-01`, today);
    const { spentMinor, projectedMinor, thisMonth, lastMonth } = currentPace(expenses, rates, currency, today);
    return { month: monthOf(today), spentMinor, projectedMinor, thisMonth, lastMonth };
  },
};

const spentTile: TileProvider<SpentTile> = {
  id: EXPENSES_TILES.spent,
  async load({ db }, { today, currency, scope }) {
    const month = monthOf(today);
    const rates = await loadRateBook(db);

    // One read covers last month, for the pace, and the whole of this one, for the limits.
    const rows = await expensesBetween(scope, `${monthsBack(month, 2)[0]}-01`, `${month}-${lastDayOfMonth(month)}`);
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
        categories: await listCategoryViews(scope),
        expenses: limitRows.filter((row) => row.date <= today),
        planned: limitRows.filter((row) => row.date > today),
        unpaidBills: unpaid((await monthFor(scope, month, today)).bills),
        rates,
        today,
      }),
    };
  },
};

export const EXPENSES_TILE_PROVIDERS: readonly TileProvider[] = [billsTile, paceTile, spentTile];
