import type { AccountView, DisplayCurrency } from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { render } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { CurrencySwitch } from '../../../components/CurrencySwitch';
import { ToastProvider } from '../../../components/Toast';
import { CurrencyProvider } from '../../../lib/currency';
import { createQueryClient } from '../../../lib/queryClient';
import { jsonResponse, type Route } from '../../../test-utils';
import { SOL_WALLET, walletsServer } from '../../crypto/cryptoFixtures';
import { AccountPage } from './AccountPage';
import { AccountsPage } from './AccountsPage';

// Shared fixtures for the accounts tests. "Now" is Tuesday 2026-12-08, 13:00 in Baku.

export const NOW = new Date('2026-12-08T09:00:00Z');
export const TODAY = '2026-12-08';

export const KAPITAL_USD: AccountView = {
  id: 'acc-usd',
  name: 'Kapital USD',
  type: 'bank',
  currency: 'USD',
  balanceMinor: 420000,
  archived: false,
};

export const CASH_AZN: AccountView = {
  id: 'acc-azn',
  name: 'Pocket cash',
  type: 'cash',
  currency: 'AZN',
  balanceMinor: 150000,
  archived: false,
};

/** Empty, so it can be archived. */
export const OLD_WALLET: AccountView = {
  id: 'acc-wallet',
  name: 'Old wallet',
  type: 'cash',
  currency: 'AZN',
  balanceMinor: 0,
  archived: false,
};

export const REVOLUT_EUR: AccountView = {
  id: 'acc-eur',
  name: 'Revolut EUR',
  type: 'bank',
  currency: 'EUR',
  balanceMinor: 0,
  archived: true,
};

export const ACCOUNTS = [KAPITAL_USD, CASH_AZN, OLD_WALLET, REVOLUT_EUR];

export const URLS = {
  listUsd: 'GET /api/money/accounts?all=1&currency=USD',
  listAzn: 'GET /api/money/accounts?all=1&currency=AZN',
  walletsUsd: 'GET /api/crypto/wallets?currency=USD',
  walletsAzn: 'GET /api/crypto/wallets?currency=AZN',
  create: 'POST /api/money/accounts',
  transfer: 'POST /api/money/transfers',
  cryptoMove: 'POST /api/money/crypto-moves',
  patch: (id: string) => `PATCH /api/money/accounts/${id}`,
  remove: (id: string) => `DELETE /api/money/accounts/${id}`,
  setBalance: (id: string) => `POST /api/money/accounts/${id}/set-balance`,
} as const;

/** 1 USD = 1.7 AZN; other currencies are not converted in these tests. */
function withDisplay(account: AccountView, currency: DisplayCurrency): AccountView {
  let displayMinor = account.balanceMinor;
  if (account.currency === 'USD' && currency === 'AZN') {
    displayMinor = Math.round(account.balanceMinor * 1.7);
  } else if (account.currency === 'AZN' && currency === 'USD') {
    displayMinor = Math.round(account.balanceMinor / 1.7);
  }
  return { ...account, displayMinor };
}

/** The accounts list routes (both display currencies), reflecting what a test changes, as the server would. */
export function accountsServer(initial: AccountView[] = ACCOUNTS) {
  let accounts = initial;
  const wallets = walletsServer([SOL_WALLET]);
  const list = (currency: DisplayCurrency) => () =>
    jsonResponse(
      200,
      accounts.map((account) => withDisplay(account, currency)),
    );
  return {
    routes: {
      [URLS.listUsd]: list('USD'),
      [URLS.listAzn]: list('AZN'),
      // The crypto section under the accounts asks for its own list.
      ...wallets.routes,
    } as Record<string, Route>,
    update(id: string, change: Partial<AccountView>) {
      accounts = accounts.map((account) => (account.id === id ? { ...account, ...change } : account));
    },
    add(account: AccountView) {
      accounts = [...accounts, account];
    },
    remove(id: string) {
      accounts = accounts.filter((account) => account.id !== id);
    },
  };
}

/** The accounts page with the shell's providers and a router for its links, plus the currency switch. */
export function renderAccounts() {
  const client = createQueryClient();
  // Retries would only slow the error tests down; the retry rule itself is tested with the query client.
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const view = render(
    <QueryClientProvider client={client}>
      <CurrencyProvider>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <CurrencySwitch />
            {/* The wallet rows are links to their pages. */}
            <MemoryRouter>
              <AccountsPage />
            </MemoryRouter>
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

/** The accounts page and one account's page under their real addresses, so a card's link can be followed. */
export function renderAccountPages(entry = '/accounts') {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const wrap = (page: ReactNode) => (
    <QueryClientProvider client={client}>
      <CurrencyProvider>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <CurrencySwitch />
            {page}
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryClientProvider>
  );
  const router = createMemoryRouter(
    [
      { path: '/accounts', element: wrap(<AccountsPage />) },
      { path: '/accounts/:id', element: wrap(<AccountPage />) },
    ],
    { initialEntries: [entry] },
  );
  const view = render(<RouterProvider router={router} />);
  return { ...view, router, client };
}
