import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../lib/api';
import { jsonResponse } from '../test-utils';
import { serverDown, startConnection } from './connection';

vi.mock('./enabled', () => ({ offlineEnabled: () => true }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('finds a server that is awake but slow again with one ping', async () => {
  const seen: string[] = [];
  let healthy = (_response: Response) => {};
  vi.stubGlobal('fetch', (path: string, init: RequestInit) => {
    seen.push(path);
    return new Promise<Response>((resolve, reject) => {
      if (path === '/api/health') healthy = resolve;
      else init.signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
    });
  });
  startConnection();

  const slow = api('/api/home').catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(9_999);
  expect(serverDown()).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await slow).toMatchObject({ status: 0, code: 'timeout' });
  expect(serverDown()).toBe(true);
  expect(seen).toEqual(['/api/home', '/api/health']);

  healthy(jsonResponse(200, {}));
  await vi.advanceTimersByTimeAsync(0);
  expect(serverDown()).toBe(false);
});
