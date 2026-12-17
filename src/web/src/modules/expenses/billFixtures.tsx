import type { BillDetailView, BillView } from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ToastProvider } from '../../components/Toast';
import { CurrencyProvider } from '../../lib/currency';
import { createQueryClient } from '../../lib/queryClient';
import { jsonResponse, type Route as ApiRoute } from '../../test-utils';
import { useAllCategories } from '../money/public';
import { CATEGORIES } from '../money/settings/settingsFixtures';
import { BillPage } from './bills/BillPage';
import { BillsPage } from './bills/BillsPage';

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

/** Archived, so it sits in the Archived group and its page is read-only. */
export const OLD_BILL: BillView = {
  id: 'bill-old',
  name: 'Old gym',
  amountMinor: 5000,
  currency: 'AZN',
  categoryId: 'cat-subscriptions',
  accountId: null,
  schedule: { kind: 'monthly', day: 5 },
  on: false,
  activeFrom: null,
  archived: true,
};

export const BILLS = [CLAUDE_BILL, INSURANCE_BILL, GYM_BILL];

/** A bill with the months it was paid, newest first, as the bill's page gets it. */
export function detailOf(bill: BillView, payments: BillDetailView['payments'] = []): BillDetailView {
  return { ...bill, payments };
}

export const PAID_DECEMBER: BillDetailView['payments'][number] = {
  month: '2026-12',
  transactionId: 'tx-dec',
  accountId: 'acc-usd',
  amountMinor: -10000,
  currency: 'USD',
  date: '2026-12-01',
};
export const PAID_NOVEMBER: BillDetailView['payments'][number] = {
  month: '2026-11',
  transactionId: 'tx-nov',
  accountId: 'acc-azn',
  amountMinor: -9500,
  currency: 'AZN',
  date: '2026-11-03',
};

/** A detail route that answers with what the test last set, as the server would. */
export function detailServer(initial: BillDetailView) {
  let current = initial;
  return {
    route: (() => jsonResponse(200, current)) as ApiRoute,
    set(change: Partial<BillDetailView>) {
      current = { ...current, ...change };
    },
  };
}

export const URLS = {
  categories: 'GET /api/money/categories?all=1',
  bills: 'GET /api/expenses/bills?all=1&currency=USD',
  bill: (id: string) => `GET /api/expenses/bills/${id}`,
  createBill: 'POST /api/expenses/bills',
  patchBill: (id: string) => `PATCH /api/expenses/bills/${id}`,
  accounts: 'GET /api/money/accounts',
  allAccounts: 'GET /api/money/accounts?all=1',
} as const;

const ACCOUNTS = [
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
] as const;

/** Every request the bills pages and their sheet make on load. */
export function billsRoutes(overrides: Record<string, ApiRoute> = {}): Record<string, ApiRoute> {
  return {
    [URLS.categories]: jsonResponse(200, CATEGORIES),
    [URLS.bills]: jsonResponse(200, [...BILLS, OLD_BILL]),
    [URLS.accounts]: jsonResponse(200, ACCOUNTS),
    [URLS.allAccounts]: jsonResponse(200, [
      ...ACCOUNTS,
      {
        id: 'acc-old',
        name: 'Closed wallet',
        type: 'cash',
        currency: 'AZN',
        balanceMinor: 0,
        archived: true,
      },
    ]),
    ...overrides,
  };
}

/** Marks the moment the categories are loaded, so a test can open the sheet once its form will be there. */
function CategoriesReady() {
  return useAllCategories().data === undefined ? null : <span data-testid="categories-ready" hidden />;
}

function Where() {
  const { pathname } = useLocation();
  return <output data-testid="location">{pathname}</output>;
}

export const location = () => screen.getByTestId('location').textContent;

/** The bills pages under their real addresses, with a stand-in for the Expenses page they link back to. */
export function renderBills(entry = '/expenses/bills') {
  const client = createQueryClient();
  // Retries would only slow the error tests down; the retry rule itself is tested with the query client.
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const view = render(
    <QueryClientProvider client={client}>
      <CurrencyProvider>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <MemoryRouter initialEntries={[entry]}>
              <Routes>
                <Route path="/expenses" element={<h1>Expenses</h1>} />
                <Route path="/expenses/bills" element={<BillsPage />} />
                <Route path="/expenses/bills/:id" element={<BillPage />} />
              </Routes>
              <Where />
            </MemoryRouter>
            <CategoriesReady />
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}
