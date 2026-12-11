import type { Currency, DisplayCurrency, LimitState } from '../../money';
import type { MonthSchedule, PeriodState, Weekday } from '../../schedules';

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

export type AnalyticsPace = {
  spentMinor: number;
  /** Running totals, one per day through `asOf`. */
  thisMonth: number[];
  /** Running totals, one per day of the month before. */
  lastMonth: number[];
  /** The same day last month, or the previous month's last day for a past month. */
  comparedTo: string;
  lastMonthToDateMinor: number;
  /** The current month only. */
  projectedMinor: number | null;
};

export type AnalyticsCategory = { categoryId: string | null; name: string; spentMinor: number; over: boolean };

export type AnalyticsMonth = { month: string; spentMinor: number };

export type AnalyticsCalendar = {
  /** `days[i]` is day `i + 1`, through `asOf`. */
  days: number[];
  costliest: { weekday: Weekday; averageMinor: number } | null;
};

export type AnalyticsIncomeMonth = { month: string; incomeMinor: number; spentMinor: number };

export type AnalyticsExpense = {
  transactionId: string;
  title: string;
  categoryName: string | null;
  date: string;
  accountName: string;
  /** In the display currency. */
  amountMinor: number;
  /** The account's own amount. */
  nativeMinor: number;
  nativeCurrency: Currency;
};

export type AnalyticsView = {
  month: string;
  currency: DisplayCurrency;
  state: 'past' | 'current';
  asOf: string;
  pace: AnalyticsPace;
  /** Largest first, zero left out. */
  categories: AnalyticsCategory[];
  /** Six, oldest first, ending with `month`. */
  months: AnalyticsMonth[];
  calendar: AnalyticsCalendar;
  bills: { billsMinor: number; otherMinor: number };
  /** Three, oldest first. */
  income: AnalyticsIncomeMonth[];
  /** Up to five. */
  biggest: AnalyticsExpense[];
};
