import type { BillView } from '@board/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { ToastProvider } from '../../components/Toast';
import { CurrencyProvider } from '../../lib/currency';
import { createQueryClient } from '../../lib/queryClient';
import { jsonResponse, type Route } from '../../test-utils';
import { useAllCategories } from '../money/public';
import { CATEGORIES } from '../money/settings/settingsFixtures';
import { BillsList } from './BillsList';

export const CLAUDE_BILL: BillView = {
  id: 'bill-claude',
  name: 'Claude',
  amountMinor: 10000,
  currency: 'USD',
  categoryId: 'cat-subscriptions',
  accountId: null,
  schedule: { kind: 'monthly', day: 1 },
  on: true,
  activeFrom: '2026-12-01',
  archived: false,
};

export const INSURANCE_BILL: BillView = {
  id: 'bill-insurance',
  name: 'Car insurance',
  amountMinor: 45000,
  currency: 'AZN',
  categoryId: 'cat-subscriptions',
  accountId: 'acc-azn',
  schedule: { kind: 'yearly', month: 3, day: 15 },
  on: true,
  activeFrom: '2026-12-01',
  archived: false,
};

/** Off, and filed under a category that has since been archived. */
export const GYM_BILL: BillView = {
  id: 'bill-gym',
  name: 'Gym',
  amountMinor: 8000,
  currency: 'AZN',
  categoryId: 'cat-gifts',
  accountId: null,
  schedule: { kind: 'monthly', day: 31 },
  on: false,
  activeFrom: null,
  archived: false,
};

export const BILLS = [CLAUDE_BILL, INSURANCE_BILL, GYM_BILL];
export const URLS = {
  categories: 'GET /api/money/categories?all=1',
  bills: 'GET /api/expenses/bills',
  createBill: 'POST /api/expenses/bills',
  patchBill: (id: string) => `PATCH /api/expenses/bills/${id}`,
  accounts: 'GET /api/money/accounts',
} as const;

/** Every request the bills list and its sheet make on load. */
export function billsRoutes(overrides: Record<string, Route> = {}): Record<string, Route> {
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

/** Marks the moment the categories are loaded, so a test can open the sheet once its form will be there. */
function CategoriesReady() {
  return useAllCategories().data === undefined ? null : <span data-testid="categories-ready" hidden />;
}

/** The bills list with the providers the app shell gives it. */
export function renderBills() {
  const client = createQueryClient();
  // Retries would only slow the error tests down; the retry rule itself is tested with the query client.
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const view = render(
    <QueryClientProvider client={client}>
      <CurrencyProvider>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <BillsList />
            <CategoriesReady />
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}
