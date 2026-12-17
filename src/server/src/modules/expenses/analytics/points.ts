import type { DisplayCurrency } from '@magnetary/shared';
import type { ExpenseRow, RateBook } from '../../money/public';

/** An expense row with its amount in the display currency, converted at the row's own date. */
export type SpendPoint = ExpenseRow & { minor: number };

export function toSpendPoints(rows: readonly ExpenseRow[], rates: RateBook, currency: DisplayCurrency): SpendPoint[] {
  return rows.map((row) => ({ ...row, minor: rates.convert(row.amountMinor, row.currency, currency, row.date) }));
}
