import { vi } from 'vitest';

export function jsonResponse(status: number, body?: unknown): Response {
  if (body === undefined) return new Response(null, { status });
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

type Route = Response | Error | (() => Response | Promise<Response>);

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
