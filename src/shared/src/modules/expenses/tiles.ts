import type { LimitView } from './types';

export const EXPENSES_TILES = { bills: 'expenses-bills', pace: 'expenses-pace', spent: 'expenses-spent' } as const;

// Money is in the display currency: each expense converted at its own date, unpaid bills at today's rate.

export type BillsTile = {
  /** The month the bills fall due in, YYYY-MM. */
  month: string;
  /** Paid and all of this month's bills, one-offs included and bills dropped from the month left out. */
  paid: number;
  total: number;
  /** Whether any bill exists at all: a bill that is not archived, or a one-off. False means nothing was ever set up. */
  hasBills: boolean;
  /** What the unpaid bills of the month still add up to. */
  dueMinor: number;
  /** The earliest unpaid bill of the month (an overdue one counts), else of next month; null when none is left. */
  next: { name: string; dueDate: string; overdue: boolean } | null;
};

export type PaceTile = {
  month: string;
  spentMinor: number;
  /** The month's spending so far, spread over all of its days, rounded. */
  projectedMinor: number;
  /** The running total through day i + 1, one entry for each day up to today. */
  thisMonth: number[];
  /** The same for every day of the month before. */
  lastMonth: number[];
};

export type SpentTile = {
  month: string;
  totalMinor: number;
  /** The day of last month that `lastMonthToDateMinor` runs up to: today's date a month back, clamped. */
  comparedTo: string;
  lastMonthToDateMinor: number;
  limits: LimitView[];
};
