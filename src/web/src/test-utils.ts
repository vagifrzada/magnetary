import {
  CHECKLIST_TILES,
  CRYPTO_TILES,
  EXPENSES_TILES,
  GOALS_TILES,
  HOME_TILES,
  lastDayOfMonth,
  MONEY_TILES,
  monthsBack,
  periodKey,
  QUOTES_TILES,
  TILE_IDS,
  TRADING_TILES,
  WEATHER_TILES,
  DEFAULT_SETTINGS,
  type DisplayCurrency,
  type HomeView,
  type MeView,
  type TileId,
  type WalletsView,
  type WalletView,
} from '@magnetary/shared';
import { fireEvent, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { zoneDate } from './lib/today';

/** 16 digits pasted into an amount field: more cents than a number holds exactly, so it is no amount. */
export const TOO_LARGE_AMOUNT = '1234567890123456';

/** The logged-in owner as `GET /api/auth/me` answers it. */
export const ME_FIXTURE: MeView = {
  user: { id: 'user-owner', email: 'owner@test.local', name: 'Owner', role: 'admin' },
  settings: DEFAULT_SETTINGS,
  timeZone: 'Asia/Baku',
  defaults: { timeZone: 'Asia/Baku', weatherPlace: 'Baku' },
  llm: { available: false, audio: false },
};

export function jsonResponse(status: number, body?: unknown): Response {
  if (body === undefined) return new Response(null, { status });
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export type Route = Response | Error | (() => Response | Promise<Response>);

/**
 * `/api/crypto/wallets` as the server answers it. The total is the active wallets' values added up unless a test
 * gives the server's own, which converts their summed USD once.
 */
export function walletsList(wallets: WalletView[], totalMinor?: number): Response {
  const total = totalMinor ?? wallets.reduce((sum, wallet) => sum + (wallet.archived ? 0 : wallet.valueMinor), 0);
  const body: WalletsView = { wallets, totalMinor: total };
  return jsonResponse(200, body);
}

/** What every session answers unless a test says otherwise: `POST /api/account/locate` (sent on every load) changes nothing. */
const DEFAULT_ROUTES: Record<string, Route> = {
  // The transaction sheets and lists ask for the tags; a test that is not about them sees none.
  'GET /api/money/tags': jsonResponse(200, []),
  'POST /api/account/locate': jsonResponse(200, {
    settings: ME_FIXTURE.settings,
    timeZone: ME_FIXTURE.timeZone,
    defaults: ME_FIXTURE.defaults,
  }),
};

/**
 * Replaces the global fetch with a mock that answers by `METHOD /path`.
 * An unrouted request fails the test loudly instead of hitting the network.
 */
export function mockApi(routes: Record<string, Route>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${String(input)}`;
    const route = routes[key] ?? DEFAULT_ROUTES[key];
    if (route === undefined) throw new Error(`unmocked request: ${key}`);
    if (route instanceof Error) throw route;
    return typeof route === 'function' ? route() : route.clone();
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const zeros = (count: number) => Array.from({ length: count }, () => 0);

/**
 * What each tile sends on a fresh install: no money, no wallets, no bills, no limits, an empty day, and a spending
 * pace with one zero for each day so far this month and each day of the month before. A tile missing here fails `tsc`.
 */
const emptyTileData = (date: string) =>
  ({
    [MONEY_TILES.netWorth]: {
      totalMinor: 0,
      banksMinor: 0,
      cryptoMinor: 0,
      changeMonthMinor: null,
      changeMonthPct: null,
      line: [],
    },
    [CRYPTO_TILES.wallets]: { totalMinor: 0, wallets: [] },
    [CHECKLIST_TILES.greeting]: { date, open: 0, total: 0 },
    [QUOTES_TILES.today]: { quote: null },
    [HOME_TILES.clock]: { timeZone: 'Asia/Baku' },
    [WEATHER_TILES.now]: { weather: null },
    [CHECKLIST_TILES.today]: { date, items: [] },
    [CHECKLIST_TILES.note]: { date, excerpt: '', more: false },
    [CHECKLIST_TILES.streak]: { date, habits: [] },
    [EXPENSES_TILES.bills]: { month: date.slice(0, 7), paid: 0, total: 0, hasBills: false, dueMinor: 0, next: null },
    [EXPENSES_TILES.pace]: {
      month: date.slice(0, 7),
      spentMinor: 0,
      projectedMinor: 0,
      thisMonth: zeros(Number(date.slice(8))),
      lastMonth: zeros(lastDayOfMonth(monthsBack(date.slice(0, 7), 2)[0]!)),
    },
    [EXPENSES_TILES.spent]: {
      month: date.slice(0, 7),
      totalMinor: 0,
      comparedTo: date,
      lastMonthToDateMinor: 0,
      limits: [],
    },
    [TRADING_TILES.month]: {
      month: date.slice(0, 7),
      balanceMinor: null,
      netMinor: 0,
      todayMinor: null,
      greenDays: 0,
      redDays: 0,
      targetMinor: null,
      days: [],
    },
    [GOALS_TILES.week]: { week: periodKey('week', date), done: 0, total: 0, furthest: null },
  }) satisfies Record<TileId, unknown>;

/** Home as an empty install sees it: every tile ok and empty. */
export function emptyHomeView(currency: DisplayCurrency): HomeView {
  const today = zoneDate();
  const data = emptyTileData(today);
  return {
    today,
    currency,
    tiles: Object.fromEntries(TILE_IDS.map((id) => [id, { ok: true, data: data[id] }])),
  };
}

/** The requests Home makes on `/`, answered with empty tiles, for tests of the shell around it. */
export function emptyHomeRoutes(): Record<string, Route> {
  return {
    'GET /api/home?currency=USD': jsonResponse(200, emptyHomeView('USD')),
    'GET /api/home?currency=AZN': jsonResponse(200, emptyHomeView('AZN')),
  };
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
    remove(id: string) {
      items = items.filter((item) => item.id !== id);
    },
  };
}

/** Picks a day with a `DatePicker`: opens its calendar, steps to the day's month and presses the day. */
export function pickDate(trigger: HTMLElement, date: string): void {
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
  const calendar = screen.getByRole('dialog', { name: 'Choose a date' });
  for (let step = 0; step < 1200 && !calendar.querySelector(`[data-date="${date}"]`); step += 1) {
    const shown = calendar.querySelector('[data-date]')!.getAttribute('data-date')!.slice(0, 7);
    fireEvent.click(within(calendar).getByRole('button', { name: date < shown ? 'Previous month' : 'Next month' }));
  }
  fireEvent.click(calendar.querySelector(`[data-date="${date}"]`)!);
}
