import type { Currency, DisplayCurrency, LimitState } from '../../money';
import type { MonthSchedule } from '../../schedules';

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
  schedule: MonthSchedule;
  /** `activeFrom !== null`. */
  on: boolean;
  /** A month's first day; after today right after switching on. */
  activeFrom: string | null;
  archived: boolean;
};

/** A payment as stored: the expense's signed amount (negative), in its account's currency. */
export type BillPaymentView = {
  transactionId: string;
  accountId: string;
  amountMinor: number;
  currency: Currency;
  date: string;
};

/** The bill with every month it was paid, newest month first. */
export type BillDetailView = BillView & { payments: (BillPaymentView & { month: string })[] };

export type ChecklistItem = {
  billId: string;
  name: string;
  amountMinor: number;
  currency: Currency;
  categoryId: string;
  accountId: string | null;
  dueDate: string;
  paid: BillPaymentView | null;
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
