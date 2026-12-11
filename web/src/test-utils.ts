import type { BoardView, DayView } from '@board/shared';
import { vi } from 'vitest';
import { bakuDate } from './lib/today';

/** 16 digits pasted into an amount field: more cents than a number holds exactly, so it is no amount. */
export const TOO_LARGE_AMOUNT = '1234567890123456';

export function jsonResponse(status: number, body?: unknown): Response {
  if (body === undefined) return new Response(null, { status });
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export type Route = Response | Error | (() => Response | Promise<Response>);

/**
 * Replaces the global fetch with a mock that answers by `METHOD /path`.
 * An unrouted request fails the test loudly instead of hitting the network.
 */
export function mockApi(routes: Record<string, Route>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${String(input)}`;
    const route = routes[key];
    if (route === undefined) throw new Error(`unmocked request: ${key}`);
    if (route instanceof Error) throw route;
    return typeof route === 'function' ? route() : route.clone();
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** The requests the board makes on `/`, answered with an empty board, for tests of the shell around it. */
export function emptyBoardRoutes(): Record<string, Route> {
  const today = bakuDate();
  const month = today.slice(0, 7);
  const board = (currency: BoardView['currency']): BoardView => ({
    today,
    month,
    currency,
    netWorth: { totalMinor: 0, banksMinor: 0, cryptoMinor: 0, changeMonthMinor: null },
    limits: [],
    leftToSpendMinor: 0,
    comingUp: [],
    bills: { paid: 0, total: 0 },
  });
  const day: DayView = { date: today, items: [], note: '' };
  return {
    'GET /api/board?currency=USD': jsonResponse(200, board('USD')),
    'GET /api/board?currency=AZN': jsonResponse(200, board('AZN')),
    [`GET /api/checklist/days/${today}`]: jsonResponse(200, day),
    [`GET /api/expenses/bills/checklist?month=${month}`]: jsonResponse(200, []),
    'GET /api/money/accounts': jsonResponse(200, []),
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
  };
}
