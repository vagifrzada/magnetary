import type { Currency, DisplayCurrency, LimitState } from '../../money';

export const BILL_CADENCES = ['monthly', 'yearly'] as const;
export type BillCadence = (typeof BILL_CADENCES)[number];

// Response views. Amounts are integer minor units.

export type BillView = {
  id: string;
  name: string;
  amountMinor: number;
  currency: Currency;
  categoryId: string;
  accountId: string | null;
  cadence: BillCadence;
  dueDay: number;
  dueMonth: number | null;
  active: boolean;
};

export type ChecklistItem = {
  billId: string;
  name: string;
  amountMinor: number;
  currency: Currency;
  categoryId: string;
  accountId: string | null;
  dueDate: string;
  paid: {
    transactionId: string;
    accountId: string;
    amountMinor: number;
    currency: Currency;
    date: string;
  } | null;
};

export type LimitView = {
  categoryId: string;
  name: string;
  limitMinor: number;
  currency: DisplayCurrency;
  spentMinor: number;
  unpaidBillsMinor: number;
  /** limit − spent − unpaid bills; may be negative. */
  remainingMinor: number;
  /** spent / limit */
  ratio: number;
  state: LimitState;
};

export type SpendingView = {
  months: string[];
  categories: { categoryId: string; name: string; totals: number[] }[];
  totals: number[];
};
