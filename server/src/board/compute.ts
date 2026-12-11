import { addDays, type ChecklistItem, type ComingUpItem, type DisplayCurrency, type LimitView } from '@board/shared';
import type { RateBook } from '../modules/money/public';

/** How many days ahead of today the "coming up" list reaches. */
const COMING_UP_DAYS = 30;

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
