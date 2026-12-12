import { lastDayOfMonth, monthsBack, type AnalyticsView, type DisplayCurrency } from '@board/shared';

// Shared fixtures for the Analytics tab. "Now" is Tuesday 2026-12-08, 13:00 in Baku (see `checklistFixtures`).

export const analyticsUrl = (month: string, currency: DisplayCurrency = 'USD') =>
  `GET /api/expenses/analytics?month=${month}&currency=${currency}`;

/** December so far (day 8): $1,284.00 against $1,460.00 by Nov 8, heading for $3,620.00; November was the dearest month. */
export function analyticsView(overrides: Partial<AnalyticsView> = {}): AnalyticsView {
  return {
    month: '2026-12',
    currency: 'USD',
    state: 'current',
    asOf: '2026-12-08',
    pace: {
      spentMinor: 128400,
      thisMonth: [0, 4500, 4500, 21000, 21000, 60000, 98000, 128400],
      lastMonth: Array.from({ length: 30 }, (_, i) => (i + 1) * 18250),
      comparedTo: '2026-11-08',
      lastMonthToDateMinor: 146000,
      projectedMinor: 362000,
    },
    categories: [
      { categoryId: 'cat-groceries', name: 'Groceries', spentMinor: 54000, over: false },
      { categoryId: 'cat-transport', name: 'Transport', spentMinor: 31000, over: false },
      { categoryId: 'cat-cafes', name: 'Cafes', spentMinor: 21400, over: false },
      { categoryId: 'cat-subscriptions', name: 'Subscriptions', spentMinor: 12000, over: true },
      { categoryId: 'cat-other', name: 'Other', spentMinor: 10000, over: false },
    ],
    months: [
      { month: '2026-07', spentMinor: 310000 },
      { month: '2026-08', spentMinor: 290000 },
      { month: '2026-09', spentMinor: 330000 },
      { month: '2026-10', spentMinor: 420000 },
      { month: '2026-11', spentMinor: 547500 },
      { month: '2026-12', spentMinor: 128400 },
    ],
    calendar: { days: [0, 4500, 0, 16500, 0, 39000, 38000, 30400], costliest: { weekday: 6, averageMinor: 39000 } },
    bills: { billsMinor: 10750, otherMinor: 117650 },
    income: [
      { month: '2026-09', incomeMinor: 500000, spentMinor: 330000 },
      { month: '2026-10', incomeMinor: 500000, spentMinor: 420000 },
      { month: '2026-11', incomeMinor: 520000, spentMinor: 547500 },
    ],
    biggest: [
      {
        transactionId: 'tx-1',
        title: 'Weekly shop',
        categoryName: 'Groceries',
        date: '2026-12-06',
        accountName: 'Kapital USD',
        amountMinor: 39000,
        nativeMinor: 39000,
        nativeCurrency: 'USD',
      },
    ],
    ...overrides,
  };
}

/** A month with nothing in it: every figure 0 and every list empty. */
export function emptyAnalyticsView(month = '2026-12', state: 'past' | 'current' = 'current'): AnalyticsView {
  const asOf = state === 'current' ? '2026-12-08' : `${month}-${lastDayOfMonth(month)}`;
  const days = Number(asOf.slice(8));
  return analyticsView({
    month,
    state,
    asOf,
    pace: {
      spentMinor: 0,
      thisMonth: Array(days).fill(0),
      lastMonth: Array(30).fill(0),
      comparedTo: '2026-11-08',
      lastMonthToDateMinor: 0,
      projectedMinor: state === 'current' ? 0 : null,
    },
    categories: [],
    months: monthsBack(month, 6).map((value) => ({ month: value, spentMinor: 0 })),
    calendar: { days: Array(days).fill(0), costliest: null },
    bills: { billsMinor: 0, otherMinor: 0 },
    income: [],
    biggest: [],
  });
}
