import type { CategoryView } from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { CurrencySwitch } from '../../../components/CurrencySwitch';
import { ToastProvider } from '../../../components/Toast';
import { CurrencyProvider } from '../../../lib/currency';
import { createQueryClient } from '../../../lib/queryClient';
import { jsonResponse, type Route } from '../../../test-utils';
import { CategoriesPage } from './CategoriesPage';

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

export const URLS = {
  categories: 'GET /api/money/categories?all=1',
  createCategory: 'POST /api/money/categories',
  patchCategory: (id: string) => `PATCH /api/money/categories/${id}`,
  usage: (id: string) => `GET /api/money/categories/${id}/usage`,
  deleteCategory: (id: string, moveTo?: string) =>
    `DELETE /api/money/categories/${id}${moveTo ? `?moveTo=${moveTo}` : ''}`,
} as const;

/** Every request the settings page makes on load. */
export function settingsRoutes(overrides: Record<string, Route> = {}): Record<string, Route> {
  return {
    [URLS.categories]: jsonResponse(200, CATEGORIES),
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
        path: '/settings/categories',
        element: (
          <>
            <CurrencySwitch />
            <CategoriesPage />
          </>
        ),
      },
      { path: '/login', element: <p>Login page</p> },
    ],
    { initialEntries: ['/settings/categories'] },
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
