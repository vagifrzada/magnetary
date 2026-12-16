import type { AccountView, CategoryView, DisplayCurrency, TransactionView, WalletView } from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { CurrencySwitch } from '../../../components/CurrencySwitch';
import { ToastProvider } from '../../../components/Toast';
import { CurrencyProvider } from '../../../lib/currency';
import { MeProvider } from '../../../lib/me';
import { createQueryClient } from '../../../lib/queryClient';
import { zoneDate } from '../../../lib/today';
import { jsonResponse, ME_FIXTURE, walletsList, type Route } from '../../../test-utils';

// Shared fixtures for the quick add and transactions tests. "Now" is Tuesday 2026-12-08, 13:00 in Baku.

export const NOW = new Date('2026-12-08T09:00:00Z');
export const TODAY = '2026-12-08';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const KAPITAL_USD: AccountView = {
  id: uuid(1),
  name: 'Kapital USD',
  type: 'bank',
  currency: 'USD',
  balanceMinor: 420000,
  archived: false,
};
export const KAPITAL_AZN: AccountView = {
  id: uuid(2),
  name: 'Kapital AZN',
  type: 'bank',
  currency: 'AZN',
  balanceMinor: 150000,
  archived: false,
};
export const CASH: AccountView = {
  id: uuid(3),
  name: 'Cash',
  type: 'cash',
  currency: 'AZN',
  balanceMinor: 32000,
  archived: false,
};
export const OLD_CARD: AccountView = {
  id: uuid(4),
  name: 'Old card',
  type: 'bank',
  currency: 'EUR',
  balanceMinor: 0,
  archived: true,
};

/** What `GET /api/money/accounts` answers: archived accounts are left out. */
export const ACCOUNTS = [KAPITAL_USD, KAPITAL_AZN, CASH];
/** What `GET /api/money/accounts?all=1` answers. */
export const ALL_ACCOUNTS = [...ACCOUNTS, OLD_CARD];

function category(n: number, name: string, kind: CategoryView['kind'], archived = false): CategoryView {
  return {
    id: uuid(100 + n),
    name,
    kind,
    limitMinor: null,
    limitCurrency: null,
    position: n,
    archived,
  };
}

export const GROCERIES = category(0, 'Groceries', 'expense');
export const EATING_OUT = category(1, 'Eating out', 'expense');
export const TRANSPORT = category(2, 'Transport', 'expense');
export const SALARY = category(3, 'Salary', 'income');
export const FREELANCE = category(4, 'Freelance', 'income');
export const UNRECORDED = category(5, 'Unrecorded', 'system');
export const OLD_HOBBY = category(6, 'Old hobby', 'expense', true);

/** What `GET /api/money/categories` answers: archived categories are left out, the system one is kept. */
export const CATEGORIES = [GROCERIES, EATING_OUT, TRANSPORT, SALARY, FREELANCE, UNRECORDED];
/** What `GET /api/money/categories?all=1` answers. */
export const ALL_CATEGORIES = [...CATEGORIES, OLD_HOBBY];

let counter = 0;

export function transaction(overrides: Partial<TransactionView> = {}): TransactionView {
  counter += 1;
  // An account that is not here is a wallet: the test says its currency.
  const account = ALL_ACCOUNTS.find((candidate) => candidate.id === overrides.accountId) ?? KAPITAL_AZN;
  return {
    id: uuid(1000 + counter),
    accountId: account.id,
    kind: 'expense',
    amountMinor: -1250,
    currency: account.currency,
    originalAmountMinor: null,
    originalCurrency: null,
    categoryId: GROCERIES.id,
    extraCategoryIds: [],
    tagIds: [],
    date: TODAY,
    note: '',
    transferGroupId: null,
    billId: null,
    billMonth: null,
    ...overrides,
  };
}

/** The request line the transactions list sends, with its parameters in the order the app writes them. */
export function listUrl(
  filters: {
    month?: string;
    accountId?: string;
    categoryId?: string;
    kind?: string;
    currency?: DisplayCurrency | null;
  } = {},
): string {
  const { month = '2026-12', accountId, categoryId, kind, currency = 'USD' } = filters;
  const query = new URLSearchParams({ month });
  if (accountId) query.set('accountId', accountId);
  if (categoryId) query.set('categoryId', categoryId);
  if (kind) query.set('kind', kind);
  if (currency) query.set('currency', currency);
  return `GET /api/money/transactions?${query}`;
}

export const URLS = {
  accounts: 'GET /api/money/accounts',
  allAccounts: 'GET /api/money/accounts?all=1',
  categories: 'GET /api/money/categories',
  allCategories: 'GET /api/money/categories?all=1',
  create: 'POST /api/money/transactions',
  patch: (id: string) => `PATCH /api/money/transactions/${id}`,
  remove: (id: string) => `DELETE /api/money/transactions/${id}`,
} as const;

/** The wallets the transactions page names its rows with, in both currencies. */
export function walletRoutes(wallets: WalletView[]): Record<string, Route> {
  return {
    'GET /api/crypto/wallets?currency=USD': walletsList(wallets),
    'GET /api/crypto/wallets?currency=AZN': walletsList(wallets),
  };
}

/** The lookups the quick add sheet makes when it opens. */
export function quickAddRoutes(overrides: Record<string, Route> = {}): Record<string, Route> {
  return {
    [URLS.accounts]: jsonResponse(200, ACCOUNTS),
    [URLS.categories]: jsonResponse(200, CATEGORIES),
    'GET /api/crypto/wallets?currency=USD': walletsList([]),
    ...overrides,
  };
}

/** Every request the transactions page makes on load, in both currencies. */
export function transactionsRoutes(
  rows: TransactionView[],
  overrides: Record<string, Route> = {},
): Record<string, Route> {
  return {
    [listUrl()]: jsonResponse(200, rows),
    [listUrl({ currency: 'AZN' })]: jsonResponse(200, rows),
    [URLS.allAccounts]: jsonResponse(200, ALL_ACCOUNTS),
    [URLS.allCategories]: jsonResponse(200, ALL_CATEGORIES),
    ...walletRoutes([]),
    ...overrides,
  };
}

/** The transactions page's requests answered with an empty current month, for tests of the shell around it. */
export function emptyTransactionsRoutes(): Record<string, Route> {
  const month = zoneDate().slice(0, 7);
  return {
    [listUrl({ month })]: jsonResponse(200, []),
    [listUrl({ month, currency: 'AZN' })]: jsonResponse(200, []),
    [URLS.allAccounts]: jsonResponse(200, ALL_ACCOUNTS),
    [URLS.allCategories]: jsonResponse(200, ALL_CATEGORIES),
    ...walletRoutes([]),
  };
}

/** The providers the app shell gives its pages, with a memory router so links and the URL work. */
export function renderWithApp(routes: RouteObject[], path: string) {
  const client = createQueryClient();
  // Retries would only slow the error tests down; the retry rule itself is tested with the query client.
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <MeProvider me={ME_FIXTURE}>
      <QueryClientProvider client={client}>
        <CurrencyProvider>
          <MotionConfig reducedMotion="user">
            <ToastProvider>
              <CurrencySwitch />
              <RouterProvider router={router} />
            </ToastProvider>
          </MotionConfig>
        </CurrencyProvider>
      </QueryClientProvider>
    </MeProvider>,
  );
  return { ...view, router, client };
}
