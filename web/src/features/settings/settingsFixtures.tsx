import type { BillView, CategoryView } from '@board/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { CurrencySwitch } from '../../components/CurrencySwitch';
import { ToastProvider } from '../../components/Toast';
import { CurrencyProvider } from '../../lib/currency';
import { createQueryClient } from '../../lib/queryClient';
import { jsonResponse, type Route } from '../../test-utils';
import { SettingsPage } from './SettingsPage';

export const GROCERIES: CategoryView = {
  id: 'cat-groceries',
  name: 'Groceries',
  kind: 'expense',
  limitMinor: 50000,
  limitCurrency: 'AZN',
  position: 0,
  archived: false,
};

export const EATING_OUT: CategoryView = {
  id: 'cat-eating-out',
  name: 'Eating out',
  kind: 'expense',
  limitMinor: null,
  limitCurrency: null,
  position: 1,
  archived: false,
};

export const SUBSCRIPTIONS: CategoryView = {
  id: 'cat-subscriptions',
  name: 'Subscriptions',
  kind: 'expense',
  limitMinor: null,
  limitCurrency: null,
  position: 2,
  archived: false,
};

export const SALARY: CategoryView = {
  id: 'cat-salary',
  name: 'Salary',
  kind: 'income',
  limitMinor: null,
  limitCurrency: null,
  position: 3,
  archived: false,
};

export const UNRECORDED: CategoryView = {
  id: 'cat-unrecorded',
  name: 'Unrecorded',
  kind: 'system',
  limitMinor: null,
  limitCurrency: null,
  position: 4,
  archived: false,
};

export const GIFTS: CategoryView = {
  id: 'cat-gifts',
  name: 'Gifts',
  kind: 'expense',
  limitMinor: 20000,
  limitCurrency: 'USD',
  position: 5,
  archived: true,
};

export const CATEGORIES = [GROCERIES, EATING_OUT, SUBSCRIPTIONS, SALARY, UNRECORDED, GIFTS];

export const CLAUDE_BILL: BillView = {
  id: 'bill-claude',
  name: 'Claude',
  amountMinor: 10000,
  currency: 'USD',
  categoryId: 'cat-subscriptions',
  accountId: null,
  cadence: 'monthly',
  dueDay: 1,
  dueMonth: null,
  active: true,
};

export const INSURANCE_BILL: BillView = {
  id: 'bill-insurance',
  name: 'Car insurance',
  amountMinor: 45000,
  currency: 'AZN',
  categoryId: 'cat-subscriptions',
  accountId: 'acc-azn',
  cadence: 'yearly',
  dueDay: 15,
  dueMonth: 3,
  active: true,
};

/** Paused, and filed under a category that has since been archived. */
export const GYM_BILL: BillView = {
  id: 'bill-gym',
  name: 'Gym',
  amountMinor: 8000,
  currency: 'AZN',
  categoryId: 'cat-gifts',
  accountId: null,
  cadence: 'monthly',
  dueDay: 31,
  dueMonth: null,
  active: false,
};

export const BILLS = [CLAUDE_BILL, INSURANCE_BILL, GYM_BILL];

export const URLS = {
  categories: 'GET /api/money/categories?all=1',
  createCategory: 'POST /api/money/categories',
  patchCategory: (id: string) => `PATCH /api/money/categories/${id}`,
  bills: 'GET /api/expenses/bills',
  createBill: 'POST /api/expenses/bills',
  patchBill: (id: string) => `PATCH /api/expenses/bills/${id}`,
  accounts: 'GET /api/money/accounts',
} as const;

/** A GET route for a list a test changes, as the server would. */
export function listServer<T extends { id: string }>(initial: T[]) {
  let items = initial;
  return {
    route: (() => jsonResponse(200, items)) as Route,
    update(id: string, change: Partial<T>) {
      items = items.map((item) => (item.id === id ? { ...item, ...change } : item));
    },
    add(item: T) {
      items = [...items, item];
    },
  };
}

/** Every request the settings page makes on load. */
export function settingsRoutes(overrides: Record<string, Route> = {}): Record<string, Route> {
  return {
    [URLS.categories]: jsonResponse(200, CATEGORIES),
    [URLS.bills]: jsonResponse(200, BILLS),
    [URLS.accounts]: jsonResponse(200, [
      {
        id: 'acc-usd',
        name: 'Kapital USD',
        type: 'bank',
        currency: 'USD',
        balanceMinor: 420000,
        archived: false,
      },
      {
        id: 'acc-azn',
        name: 'Pocket cash',
        type: 'cash',
        currency: 'AZN',
        balanceMinor: 150000,
        archived: false,
      },
    ]),
    ...overrides,
  };
}

/**
 * The settings page with the providers the app shell gives it, plus the currency switch from the top bar.
 * Logging out lands on a stand-in login page.
 */
export function renderSettings() {
  const client = createQueryClient();
  // Retries would only slow the error tests down; the retry rule itself is tested with the query client.
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const router = createMemoryRouter(
    [
      {
        path: '/settings',
        element: (
          <>
            <CurrencySwitch />
            <SettingsPage />
          </>
        ),
      },
      { path: '/login', element: <p>Login page</p> },
    ],
    { initialEntries: ['/settings'] },
  );
  const view = render(
    <QueryClientProvider client={client}>
      <CurrencyProvider>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}
