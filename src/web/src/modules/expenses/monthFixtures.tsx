import type { ReactNode } from 'react';
import type { AccountView, CategoryView, Locale, MonthBillView, MonthView } from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ToastProvider } from '../../components/Toast';
import { CurrencyProvider } from '../../lib/currency';
import { MeProvider } from '../../lib/me';
import { createQueryClient } from '../../lib/queryClient';
import { jsonResponse, ME_FIXTURE, mockApi, type Route } from '../../test-utils';
import { CATEGORIES } from '../money/settings/settingsFixtures';
import { AnalyticsPage } from './AnalyticsPage';
import { ExpensesPage } from './ExpensesPage';
import { MonthlyBillsPage } from './MonthlyBillsPage';

// Shared fixtures for the Expenses page and its Monthly bills tab. "Now" is Tuesday 2026-12-08, 13:00 in Baku.

export const NOW = new Date('2026-12-08T09:00:00Z');
export const TODAY = '2026-12-08';
export const MONTH = '2026-12';

export const USD_ACCOUNT: AccountView = {
  id: 'acc-usd',
  name: 'Kapital USD',
  type: 'bank',
  currency: 'USD',
  balanceMinor: 420000,
  archived: false,
};

export const AZN_ACCOUNT: AccountView = {
  id: 'acc-azn',
  name: 'Kapital AZN',
  type: 'bank',
  currency: 'AZN',
  balanceMinor: 150000,
  archived: false,
};

/** A stored row of a bill: Rent in AZN, unpaid, due on the 15th, unless `overrides` say otherwise. */
export function monthBill(overrides: Partial<MonthBillView> = {}): MonthBillView {
  return {
    id: 'row-rent',
    billId: 'bill-rent',
    name: 'Rent',
    amountMinor: 90000,
    currency: 'AZN',
    categoryId: 'cat-housing',
    accountId: 'acc-azn',
    dueDate: '2026-12-15',
    paid: null,
    preview: false,
    ...overrides,
  };
}

/** The month as the server answers it: December, stored, with no note. */
export function monthView(overrides: Partial<MonthView> = {}): MonthView {
  return { month: MONTH, state: 'current', bills: [], note: '', noteUpdatedAt: null, ...overrides };
}

/** Unpaid, no default account, due Dec 1 (overdue on Dec 8). */
export const CLAUDE = monthBill({
  id: 'row-claude',
  billId: 'bill-claude',
  name: 'Claude',
  amountMinor: 10000,
  currency: 'USD',
  categoryId: 'cat-subscriptions',
  accountId: null,
  dueDate: '2026-12-01',
});

/** Paid from Kapital USD. */
export const SPOTIFY = monthBill({
  id: 'row-spotify',
  billId: 'bill-spotify',
  name: 'Spotify',
  amountMinor: 750,
  currency: 'USD',
  categoryId: 'cat-subscriptions',
  accountId: 'acc-usd',
  dueDate: '2026-12-03',
  paid: { transactionId: 'tx-spotify', accountId: 'acc-usd', amountMinor: -750, currency: 'USD', date: '2026-12-03' },
});

/** Unpaid AZN bill paid from the AZN account, due later this month. */
export const RENT = monthBill();

/** Unpaid AZN bill whose default account is in USD, so the server converts it. */
export const INTERNET = monthBill({
  id: 'row-internet',
  billId: 'bill-internet',
  name: 'Internet',
  amountMinor: 3000,
  accountId: 'acc-usd',
  dueDate: '2026-12-20',
});

export const BILLS = [CLAUDE, SPOTIFY, RENT, INTERNET];

/** Rent and Internet's category, after the settings fixtures' ones. */
export const HOUSING: CategoryView = {
  id: 'cat-housing',
  name: 'Housing',
  kind: 'expense',
  limitMinor: null,
  limitCurrency: null,
  position: 6,
  archived: false,
};

export const MONTH_CATEGORIES = [...CATEGORIES, HOUSING];

/** The same bills as a future month previews them: not stored, due in January. */
export function previewOf(bill: MonthBillView, dueDate: string): MonthBillView {
  return { ...bill, id: `preview:${bill.billId}`, dueDate, paid: null, preview: true };
}

export const URLS = {
  month: (month: string = MONTH) => `GET /api/expenses/months/${month}`,
  accounts: 'GET /api/money/accounts',
  allAccounts: 'GET /api/money/accounts?all=1',
  categories: 'GET /api/money/categories?all=1',
} as const;

/** Every request the Monthly bills tab makes on load, answered with the fixtures above. */
export function monthRoutes(overrides: Record<string, Route> = {}): Record<string, Route> {
  return {
    [URLS.month()]: jsonResponse(200, monthView({ bills: BILLS })),
    [URLS.accounts]: jsonResponse(200, [USD_ACCOUNT, AZN_ACCOUNT]),
    [URLS.allAccounts]: jsonResponse(200, [USD_ACCOUNT, AZN_ACCOUNT]),
    [URLS.categories]: jsonResponse(200, MONTH_CATEGORIES),
    ...overrides,
  };
}

/** A month route that reflects what a test last set, as the server would. */
export function monthServer(initial: MonthView) {
  let current = initial;
  return {
    route: (() => jsonResponse(200, current)) as Route,
    set(change: Partial<MonthView>) {
      current = { ...current, ...change };
    },
  };
}

/** The Expenses pages under their real addresses, with the providers the app shell gives them. Monthly bills first. */
export function renderExpenses(
  entry = '/expenses/monthly-bills',
  routes: Record<string, Route> = monthRoutes(),
  locale: Locale = 'en',
) {
  const me = { ...ME_FIXTURE, settings: { ...ME_FIXTURE.settings, locale } };
  // The sign-in's location lookup answers with the same settings, so the language is not undone.
  const fetchMock = mockApi({
    'POST /api/account/locate': jsonResponse(200, {
      settings: me.settings,
      timeZone: me.timeZone,
      defaults: me.defaults,
    }),
    ...routes,
  });
  const client = createQueryClient();
  // Retries would only slow the error tests down, so they are off unless a test is about them.
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const wrap = (page: ReactNode) => (
    <MeProvider me={me}>
      <QueryClientProvider client={client}>
        <CurrencyProvider>
          <MotionConfig reducedMotion="user">
            <ToastProvider>{page}</ToastProvider>
          </MotionConfig>
        </CurrencyProvider>
      </QueryClientProvider>
    </MeProvider>
  );
  const router = createMemoryRouter(
    [
      { path: '/expenses', element: wrap(<ExpensesPage />) },
      { path: '/expenses/monthly-bills', element: wrap(<MonthlyBillsPage />) },
      { path: '/expenses/analytics', element: wrap(<AnalyticsPage />) },
      { path: '/expenses/bills', element: <h1>All bills</h1> },
    ],
    { initialEntries: [entry] },
  );
  const view = render(<RouterProvider router={router} />);
  return { ...view, router, fetchMock, client };
}
