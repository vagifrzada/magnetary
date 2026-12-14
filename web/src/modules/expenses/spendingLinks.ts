import { isPeriodKey, type TransactionView } from '@magnetary/shared';

/** What kind of expense the Spending page shows: bill payments only, or everything that is not a bill. */
export type SpendingType = 'bill' | 'everyday';

/** The Spending page's filters, kept in its address next to `?month=`. */
export type SpendingFilters = {
  month: string;
  /** `?day=`, a day of `month`. */
  day?: string;
  /** `?category=`, a category id. */
  category?: string;
  /** `?type=bill|everyday`. */
  type?: SpendingType;
  /** `?tx=`, an expense to open once the list has loaded. */
  tx?: string;
};

/** The attributes of a link that opens a filtered list in a new browser tab. */
export const NEW_TAB = { target: '_blank', rel: 'noopener noreferrer' } as const;

/** `/expenses?month=…` with whichever filters are set. */
export function spendingHref({ month, day, category, type, tx }: SpendingFilters): string {
  const query = new URLSearchParams({ month });
  if (day) query.set('day', day);
  if (category) query.set('category', category);
  if (type) query.set('type', type);
  if (tx) query.set('tx', tx);
  return `/expenses?${query}`;
}

/** The month's income on the Transactions page. */
export function incomeHref(month: string): string {
  return `/transactions?${new URLSearchParams({ month, kind: 'income' })}`;
}

/** A `?day=` is kept only when it is a real day of the month shown. */
export function readDay(raw: string | null, month: string): string | null {
  return raw !== null && raw.startsWith(`${month}-`) && isPeriodKey('day', raw) ? raw : null;
}

export function readType(raw: string | null): SpendingType | null {
  return raw === 'bill' || raw === 'everyday' ? raw : null;
}

/** A bill payment is an expense linked to a bill. */
export function matchesType(row: TransactionView, type: SpendingType | null): boolean {
  return type === null || (row.billId !== null) === (type === 'bill');
}
