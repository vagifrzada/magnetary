import type { Currency, DisplayCurrency, LimitState } from '../../money';
import type { MonthSchedule, PeriodState } from '../../schedules';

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

/** @deprecated A bill's month as the old checklist showed it; read `MonthView` instead. */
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

/** One bill of a month: a stored row, or the preview of a bill a future month will list. */
export type MonthBillView = {
  /** The stored row's id, or `preview:<billId>`. */
  id: string;
  /** Null for a one-off. */
  billId: string | null;
  name: string;
  amountMinor: number;
  currency: Currency;
  categoryId: string;
  accountId: string | null;
  dueDate: string;
  paid: BillPaymentView | null;
  preview: boolean;
};

export type MonthView = {
  month: string;
  state: PeriodState;
  bills: MonthBillView[];
  /** The month's markdown note; '' when there is none. */
  note: string;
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
