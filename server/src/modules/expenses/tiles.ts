import {
  addDays,
  EXPENSES_TILES,
  lastDayOfMonth,
  monthOf,
  monthsBack,
  sameDayLastMonth,
  type BillsTile,
  type ChecklistItem,
  type PaceTile,
  type SpentTile,
} from '@board/shared';
import { expensesBetween, listCategoryViews, loadRateBook } from '../money/public';
import type { TileProvider } from '../types';
import { checklistFor } from './months/service';
import { computeLimits } from './limits';
import { spendingPace } from './pace';

const unpaid = (items: ChecklistItem[]) => items.filter((item) => item.paid === null);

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
    return spendingPace(
      expenses.map((e) => ({ date: e.date, minor: rates.convert(e.amountMinor, e.currency, currency, e.date) })),
      today,
    );
  },
};

const spentTile: TileProvider<SpentTile> = {
  id: EXPENSES_TILES.spent,
  async load({ db }, { today, currency }) {
    const month = monthOf(today);
    const comparedTo = sameDayLastMonth(today);
    const rates = await loadRateBook(db);

    const expenses = await expensesBetween(db, `${month}-01`, `${month}-${lastDayOfMonth(month)}`);
    const lastMonth = await expensesBetween(db, `${monthOf(comparedTo)}-01`, comparedTo);
    const inDisplay = (rows: typeof expenses) =>
      rows.reduce((sum, e) => sum + rates.convert(e.amountMinor, e.currency, currency, e.date), 0);

    return {
      month,
      totalMinor: inDisplay(expenses),
      comparedTo,
      lastMonthToDateMinor: inDisplay(lastMonth),
      limits: computeLimits({
        categories: await listCategoryViews(db),
        expenses: expenses.flatMap(({ categoryId, amountMinor, currency, date }) =>
          categoryId === null ? [] : [{ categoryId, amountMinor, currency, date }],
        ),
        unpaidBills: unpaid(await checklistFor(db, month, today)),
        rates,
        today,
      }),
    };
  },
};

export const EXPENSES_TILE_PROVIDERS: readonly TileProvider[] = [billsTile, paceTile, spentTile];
