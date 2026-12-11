import type { AccountView, ChecklistItem } from '@board/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { ToastProvider } from '../../components/Toast';
import { CurrencyProvider } from '../../lib/currency';
import { createQueryClient } from '../../lib/queryClient';
import { jsonResponse, type Route } from '../../test-utils';
import { BillsChecklist } from './BillsChecklist';

// Shared fixtures for the monthly bills checklist tests. "Now" is Tuesday 2026-12-08, 13:00 in Baku.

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

/** Unpaid, no default account, due Dec 1 (overdue on Dec 8). */
export const CLAUDE: ChecklistItem = {
  billId: 'bill-claude',
  name: 'Claude',
  amountMinor: 10000,
  currency: 'USD',
  categoryId: 'cat-subscriptions',
  accountId: null,
  dueDate: '2026-12-01',
  paid: null,
};

/** Paid from Kapital USD. */
export const SPOTIFY: ChecklistItem = {
  billId: 'bill-spotify',
  name: 'Spotify',
  amountMinor: 750,
  currency: 'USD',
  categoryId: 'cat-subscriptions',
  accountId: 'acc-usd',
  dueDate: '2026-12-03',
  paid: {
    transactionId: 'tx-spotify',
    accountId: 'acc-usd',
    amountMinor: -750,
    currency: 'USD',
    date: '2026-12-03',
  },
};

/** Unpaid AZN bill paid from the AZN account, due later this month. */
export const RENT: ChecklistItem = {
  billId: 'bill-rent',
  name: 'Rent',
  amountMinor: 90000,
  currency: 'AZN',
  categoryId: 'cat-housing',
  accountId: 'acc-azn',
  dueDate: '2026-12-15',
  paid: null,
};

/** Unpaid AZN bill whose default account is in USD, so the server converts it. */
export const INTERNET: ChecklistItem = {
  billId: 'bill-internet',
  name: 'Internet',
  amountMinor: 3000,
  currency: 'AZN',
  categoryId: 'cat-housing',
  accountId: 'acc-usd',
  dueDate: '2026-12-20',
  paid: null,
};

export const CHECKLIST: ChecklistItem[] = [CLAUDE, SPOTIFY, RENT, INTERNET];

export const URLS = {
  checklist: `GET /api/expenses/bills/checklist?month=${MONTH}`,
  accounts: 'GET /api/money/accounts',
} as const;

/** Every request the bills checklist makes on load, answered with the fixtures above. */
export function billsRoutes(overrides: Record<string, Route> = {}): Record<string, Route> {
  return {
    [URLS.checklist]: jsonResponse(200, CHECKLIST),
    [URLS.accounts]: jsonResponse(200, [USD_ACCOUNT, AZN_ACCOUNT]),
    ...overrides,
  };
}

/** The bills checklist with the providers the app shell gives it. */
export function renderBills({ retry = false }: { retry?: boolean } = {}) {
  const client = createQueryClient();
  // Retries would only slow the error tests down, so they are off unless a test is about them.
  if (!retry) {
    client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  }
  const view = render(
    <QueryClientProvider client={client}>
      <CurrencyProvider>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <BillsChecklist month={MONTH} today={TODAY} />
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}
