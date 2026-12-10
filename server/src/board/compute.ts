import {
  addDays,
  limitState,
  type AccountView,
  type CategoryView,
  type ChecklistItem,
  type ComingUpItem,
  type Currency,
  type DisplayCurrency,
  type LimitView,
} from '@board/shared';
import type { RateBook } from '../fx/ratebook';

/** How many days ahead of today the "coming up" list reaches. */
const COMING_UP_DAYS = 30;

export type LimitExpense = { categoryId: string; amountMinor: number; currency: Currency; date: string };
export type LimitBill = { categoryId: string; amountMinor: number; currency: Currency };

/**
 * One row per non-archived category that has a limit, in category order. Each expense converts into the limit
 * currency at its own date and each unpaid bill at `today`. Amounts are positive.
 */
export function computeLimits(input: {
  categories: CategoryView[];
  expenses: LimitExpense[];
  unpaidBills: LimitBill[];
  rates: RateBook;
  today: string;
}): LimitView[] {
  const { expenses, unpaidBills, rates, today } = input;
  return input.categories
    .filter((c) => !c.archived && c.kind === 'expense' && c.limitMinor !== null && c.limitCurrency !== null)
    .sort((a, b) => a.position - b.position)
    .map((c) => {
      const limitMinor = c.limitMinor!;
      const currency = c.limitCurrency!;
      let spentMinor = 0;
      for (const e of expenses) {
        if (e.categoryId === c.id) spentMinor += rates.convert(e.amountMinor, e.currency, currency, e.date);
      }
      let unpaidBillsMinor = 0;
      for (const b of unpaidBills) {
        if (b.categoryId === c.id) unpaidBillsMinor += rates.convert(b.amountMinor, b.currency, currency, today);
      }
      return {
        categoryId: c.id,
        name: c.name,
        limitMinor,
        currency,
        spentMinor,
        unpaidBillsMinor,
        remainingMinor: limitMinor - spentMinor - unpaidBillsMinor,
        ratio: limitMinor === 0 ? (spentMinor === 0 ? 0 : 1) : spentMinor / limitMinor,
        state: limitState(spentMinor, limitMinor),
      };
    });
}

/** The remaining amounts of all limits in the display currency at today's rate. Negatives stay negative. */
export function leftToSpend(limits: LimitView[], rates: RateBook, display: DisplayCurrency, today: string): number {
  return limits.reduce((sum, l) => sum + rates.convert(l.remainingMinor, l.currency, display, today), 0);
}

/** Unpaid items due within 30 days of today, overdue ones included, in due-date order. */
export function comingUp(items: ChecklistItem[], today: string): ComingUpItem[] {
  const until = addDays(today, COMING_UP_DAYS);
  return items
    .filter((i) => i.paid === null && i.dueDate <= until)
    .map((i) => ({ ...i, overdue: i.dueDate < today }))
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
}

/** Non-archived bank and cash accounts plus the crypto value (USD cents), in the display currency at today's rate. */
export function netWorth(
  accounts: AccountView[],
  rates: RateBook,
  display: DisplayCurrency,
  today: string,
  cryptoUsdMinor: number,
): { totalMinor: number; banksMinor: number; cryptoMinor: number } {
  const banksMinor = accounts
    .filter((a) => !a.archived)
    .reduce((sum, a) => sum + rates.convert(a.balanceMinor, a.currency, display, today), 0);
  // No crypto needs no rate, so a board of AZN accounts keeps working before the first rates arrive.
  const cryptoMinor = cryptoUsdMinor === 0 ? 0 : rates.convert(cryptoUsdMinor, 'USD', display, today);
  return { totalMinor: banksMinor + cryptoMinor, banksMinor, cryptoMinor };
}
