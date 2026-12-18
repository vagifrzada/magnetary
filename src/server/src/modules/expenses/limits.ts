import { categoryFits, limitState, type CategoryView, type Currency, type LimitView } from '@magnetary/shared';
import type { RateBook } from '../money/public';

export type LimitExpense = { categoryId: string; amountMinor: number; currency: Currency; date: string };
export type LimitBill = { categoryId: string; amountMinor: number | null; currency: Currency };

/**
 * One row per non-archived category that has a limit, in category order. Each expense converts into the limit
 * currency at its own date and each unpaid bill at `today`. Amounts are positive. `planned` are expenses dated after
 * today: like an unpaid bill they only lower `remainingMinor`, never `spentMinor`, `ratio` or `state`.
 */
export function computeLimits(input: {
  categories: CategoryView[];
  expenses: LimitExpense[];
  planned?: LimitExpense[];
  unpaidBills: LimitBill[];
  rates: RateBook;
  today: string;
}): LimitView[] {
  const { expenses, planned = [], unpaidBills, rates, today } = input;
  return input.categories
    .filter((c) => !c.archived && categoryFits(c.kind, 'expense') && c.limitMinor !== null && c.limitCurrency !== null)
    .sort((a, b) => a.position - b.position)
    .map((c) => {
      const limitMinor = c.limitMinor!;
      const currency = c.limitCurrency!;
      let spentMinor = 0;
      for (const e of expenses) {
        if (e.categoryId === c.id) spentMinor += rates.convert(e.amountMinor, e.currency, currency, e.date);
      }
      let plannedMinor = 0;
      for (const e of planned) {
        if (e.categoryId === c.id) plannedMinor += rates.convert(e.amountMinor, e.currency, currency, e.date);
      }
      let unpaidBillsMinor = 0;
      for (const b of unpaidBills) {
        // A bill without an amount counts nothing until it is paid.
        if (b.categoryId === c.id && b.amountMinor !== null)
          unpaidBillsMinor += rates.convert(b.amountMinor, b.currency, currency, today);
      }
      return {
        categoryId: c.id,
        name: c.name,
        limitMinor,
        currency,
        spentMinor,
        unpaidBillsMinor,
        remainingMinor: limitMinor - spentMinor - unpaidBillsMinor - plannedMinor,
        ratio: limitMinor === 0 ? (spentMinor === 0 ? 0 : 1) : spentMinor / limitMinor,
        state: limitState(spentMinor, limitMinor),
      };
    });
}
