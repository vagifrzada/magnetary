import type { AccountView, BoardView, ChecklistItem, DayItemView, DayView } from '@board/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { CurrencySwitch } from '../../components/CurrencySwitch';
import { ToastProvider } from '../../components/Toast';
import { CurrencyProvider } from '../../lib/currency';
import { createQueryClient } from '../../lib/queryClient';
import { jsonResponse, type mockApi, type Route } from '../../test-utils';
import { BoardPage } from './BoardPage';

// Shared fixtures for the board tests. "Now" is Tuesday 2026-12-08, 13:00 in Baku.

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

export const DAY: DayView = {
  date: TODAY,
  items: [
    {
      id: 'item-domain',
      text: 'Renew domain',
      done: false,
      carriedFrom: '2026-12-07',
      templateItemId: null,
      preview: false,
    },
    { id: 'item-call', text: 'Call supplier', done: true, carriedFrom: null, templateItemId: null, preview: false },
    { id: 'item-gym', text: 'Gym', done: false, carriedFrom: null, templateItemId: null, preview: false },
  ],
  note: 'Ask about the parcel',
};

export function boardView(overrides: Partial<BoardView> = {}): BoardView {
  return {
    today: TODAY,
    month: MONTH,
    currency: 'USD',
    netWorth: {
      totalMinor: 1243000,
      banksMinor: 420000,
      cryptoMinor: 823000,
      changeMonthMinor: 37200,
    },
    limits: [
      {
        categoryId: 'cat-groceries',
        name: 'Groceries',
        limitMinor: 50000,
        currency: 'AZN',
        spentMinor: 42000,
        unpaidBillsMinor: 0,
        remainingMinor: 8000,
        ratio: 0.84,
        state: 'warn',
      },
      {
        categoryId: 'cat-eating-out',
        name: 'Eating out',
        limitMinor: 20000,
        currency: 'USD',
        spentMinor: 5000,
        unpaidBillsMinor: 0,
        remainingMinor: 15000,
        ratio: 0.25,
        state: 'ok',
      },
    ],
    leftToSpendMinor: 37600,
    comingUp: [
      { ...CLAUDE, overdue: true },
      { ...RENT, overdue: false },
      { ...INTERNET, overdue: false },
      { ...CLAUDE, dueDate: '2027-01-01', overdue: false },
    ],
    bills: { paid: 1, total: 4 },
    ...overrides,
  };
}

/** The same board in AZN (1 USD = 1.7 AZN). */
export function aznBoardView(): BoardView {
  return boardView({
    currency: 'AZN',
    netWorth: {
      totalMinor: 2113100,
      banksMinor: 714000,
      cryptoMinor: 1399100,
      changeMonthMinor: 63240,
    },
    leftToSpendMinor: 63920,
  });
}

export const URLS = {
  boardUsd: 'GET /api/board?currency=USD',
  boardAzn: 'GET /api/board?currency=AZN',
  day: `GET /api/checklist/days/${TODAY}`,
  addItem: `POST /api/checklist/days/${TODAY}/items`,
  note: `PUT /api/checklist/days/${TODAY}/note`,
  checklist: `GET /api/expenses/bills/checklist?month=${MONTH}`,
  accounts: 'GET /api/money/accounts',
} as const;

/** Every request the board makes on load, answered with the fixtures above. */
export function boardRoutes(overrides: Record<string, Route> = {}): Record<string, Route> {
  return {
    [URLS.boardUsd]: jsonResponse(200, boardView()),
    [URLS.boardAzn]: jsonResponse(200, aznBoardView()),
    [URLS.day]: jsonResponse(200, DAY),
    [URLS.checklist]: jsonResponse(200, CHECKLIST),
    [URLS.accounts]: jsonResponse(200, [USD_ACCOUNT, AZN_ACCOUNT]),
    ...overrides,
  };
}

/** A day route that keeps what the item routes change, as the server would, so reloads show it. */
export function dayServer(initial: DayView = DAY) {
  let day = initial;
  return {
    route: (() => jsonResponse(200, day)) as Route,
    tick(id: string, done: boolean) {
      day = { ...day, items: day.items.map((item) => (item.id === id ? { ...item, done } : item)) };
    },
    add(item: DayItemView) {
      day = { ...day, items: [...day.items, item] };
    },
    remove(id: string) {
      day = { ...day, items: day.items.filter((item) => item.id !== id) };
    },
  };
}

/** The board page with the providers the app shell gives it, plus the currency switch from the top bar. */
export function renderBoard({ retry = false }: { retry?: boolean } = {}) {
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
            <CurrencySwitch />
            <BoardPage />
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

type FetchMock = ReturnType<typeof mockApi>;

/** The parsed JSON bodies of every request sent as `METHOD /path`, in order (undefined for no body). */
export function requestsTo(fetchMock: FetchMock, key: string): unknown[] {
  return fetchMock.mock.calls
    .filter(([input, init]) => `${init?.method ?? 'GET'} ${String(input)}` === key)
    .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : undefined));
}

/** A response the test hands out later, to hold a request in flight. */
export function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
