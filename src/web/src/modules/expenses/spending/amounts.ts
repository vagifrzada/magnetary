import type { TransactionView } from '@magnetary/shared';

/** What a row cost in the display currency, as a positive number; undefined without exchange rates. */
export const spent = (row: TransactionView) =>
  row.displayMinor === undefined ? undefined : Math.abs(row.displayMinor);

/** Adds up what the rows cost, or null when one of them has no amount in the display currency. */
export function total(rows: readonly TransactionView[]): number | null {
  let sum = 0;
  for (const row of rows) {
    const minor = spent(row);
    if (minor === undefined) return null;
    sum += minor;
  }
  return sum;
}

/** A day this many times dearer than the next one would flatten the rest, so its bar is cut instead. */
const CUT_FROM = 2;

/**
 * The amount a full bar stands for, and the day (from 0) whose bar is cut short, if one is. A cut bar fills the chart and
 * the next dearest day reaches three quarters of it.
 */
export function barScale(days: readonly number[]): { full: number; cut: number | null } {
  const [first = 0, second = 0] = [...days].sort((a, b) => b - a);
  if (second > 0 && first > second * CUT_FROM) return { full: second / 0.75, cut: days.indexOf(first) };
  return { full: first, cut: null };
}
