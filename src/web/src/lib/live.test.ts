import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { jsonResponse } from '../test-utils';
import { api } from './api';
import { startLive } from './live';

/** Every stream the app opened, the newest last. */
let streams: { send: (text: string) => void; drop: () => void }[] = [];
let refuse = false;
let ownVersion = 0;
let client: QueryClient;
let stop: () => void;
let reloads: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers();
  streams = [];
  refuse = false;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (path !== '/api/live')
      return new Response('{}', {
        headers: { ...jsonResponse(200, {}).headers, 'x-magnetary-version': `${ownVersion}` },
      });
    if (refuse) throw new TypeError('offline');
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        streams.push({ send: (text) => controller.enqueue(encoder.encode(text)), drop: () => controller.close() });
        init.signal!.addEventListener('abort', () => controller.error(new DOMException('', 'AbortError')));
      },
    });
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  });
  client = new QueryClient();
  reloads = vi.spyOn(client, 'invalidateQueries');
  stop = startLive(client);
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

it('reloads for another device’s change, not for its own', async () => {
  await pass(0);
  streams[0]!.send('data: 10\n\n');
  await pass(200);
  expect(reloads).not.toHaveBeenCalled();

  ownVersion = 11;
  await api('/api/goals', { method: 'POST', body: {} });
  streams[0]!.send('data: 11\n\n');
  await pass(200);
  expect(reloads).not.toHaveBeenCalled();

  // Cut in the middle of a line, as a network may.
  streams[0]!.send(': \n\nda');
  streams[0]!.send('ta: 12\n\n');
  await pass(200);
  expect(reloads).toHaveBeenCalledTimes(1);
});

it('waits for this device’s own changes, so a tap is never undone by an older answer', async () => {
  await pass(0);
  streams[0]!.send('data: 10\n\n');
  let finish = () => {};
  const mutation = client.getMutationCache().build(client, {
    mutationFn: () => new Promise<void>((resolve) => (finish = resolve)),
  });
  void mutation.execute(undefined);
  await pass(0);
  streams[0]!.send('data: 11\n\n');
  await pass(1_000);
  expect(reloads).not.toHaveBeenCalled();
  finish();
  await pass(200);
  expect(reloads).toHaveBeenCalledTimes(1);
});

it('comes back by itself after a server that went silent, and loads what it missed', async () => {
  await pass(0);
  streams[0]!.send('data: 10\n\n');
  refuse = true;
  await pass(60_000);
  expect(streams).toHaveLength(1);
  refuse = false;
  await pass(5_000);
  expect(streams).toHaveLength(2);
  streams[1]!.send('data: 14\n\n');
  await pass(200);
  expect(reloads).toHaveBeenCalledTimes(1);
});
