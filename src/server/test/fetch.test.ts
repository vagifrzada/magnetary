import { describe, expect, it, vi } from 'vitest';
import { withTimeout } from '../src/fetch';

const neverResolves = () =>
  vi.fn<typeof fetch>(
    (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      }),
  );

describe('withTimeout', () => {
  it('passes the request on with an abort signal and keeps the other init options', async () => {
    const inner = vi.fn<typeof fetch>(async () => new Response('ok'));
    await withTimeout(inner, 1000)('https://example.test/', { method: 'POST' });
    const [url, init] = inner.mock.calls[0];
    expect(url).toBe('https://example.test/');
    expect(init?.method).toBe('POST');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(init?.signal?.aborted).toBe(false);
  });

  it('aborts a request that never answers once the time is up', async () => {
    const hung = neverResolves();
    await expect(withTimeout(hung, 20)('https://example.test/')).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('defaults to 10 seconds', async () => {
    const inner = vi.fn<typeof fetch>(async () => new Response('ok'));
    const spy = vi.spyOn(AbortSignal, 'timeout');
    await withTimeout(inner)('https://example.test/');
    expect(spy).toHaveBeenCalledWith(10_000);
    spy.mockRestore();
  });
});
