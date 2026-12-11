import { lastDayOfMonth, monthOf, monthsBack, type DisplayCurrency, type SpendingView } from '@board/shared';
import type { Db } from '../../db/client';
import { expensesBetween, listCategoryViews, loadRateBook } from '../money/public';

/**
 * Expense totals per category and month for the `months` months ending with the month of `today`, oldest
 * first. Each expense converts into `currency` at its own date. Categories that are zero in every month
 * are left out; the rest follow category order. Income, corrections, transfers and crypto moves never count.
 */
export async function spendingFor(
  db: Db,
  today: string,
  currency: DisplayCurrency,
  months: number,
): Promise<SpendingView> {
  const window = monthsBack(monthOf(today), months);
  const last = window[months - 1];
  const rates = await loadRateBook(db);

  const expenses = await expensesBetween(db, `${window[0]}-01`, `${last}-${lastDayOfMonth(last)}`);

  const byCategory = new Map<string, number[]>();
  const totals = window.map(() => 0);
  for (const expense of expenses) {
    if (expense.categoryId === null) continue;
    const column = window.indexOf(monthOf(expense.date));
    const converted = rates.convert(expense.amountMinor, expense.currency, currency, expense.date);
    const row = byCategory.get(expense.categoryId) ?? window.map(() => 0);
    row[column] += converted;
    byCategory.set(expense.categoryId, row);
    totals[column] += converted;
  }

  const categoryViews = await listCategoryViews(db);
  return {
    months: window,
    categories: categoryViews.flatMap((category) => {
      const row = byCategory.get(category.id);
      return row?.some((minor) => minor !== 0) ? [{ categoryId: category.id, name: category.name, totals: row }] : [];
    }),
    totals,
  };
}
