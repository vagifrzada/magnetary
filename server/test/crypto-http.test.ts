import { describe, expect, it, vi } from 'vitest';
import { createLimiter, fetchJson } from '../src/modules/crypto/http';
import { ProviderError } from '../src/modules/crypto/types';

const URL_WITH_KEY = 'https://x.test/v2/SECRET?api-key=SECRET';

/** The error a call rejects with; fails the test when it resolves. */
const failure = (call: Promise<unknown>) =>
  call.then(
    () => Promise.reject(new Error('Expected the call to reject.')),
    (e: unknown) => e as ProviderError,
  );

describe('createLimiter', () => {
  it('spaces calls by the minimum interval', async () => {
    let clock = 1000;
    const sleeps: number[] = [];
    const sleep = async (ms: number) => {
      sleeps.push(ms);
      clock += ms;
    };
    const limit = createLimiter(450, sleep, () => clock);
    const order: number[] = [];
    const [a, b, c] = await Promise.all([
      limit(async () => order.push(1)),
      limit(async () => order.push(2)),
      limit(async () => order.push(3)),
    ]);
    expect([a, b, c]).toEqual([1, 2, 3]);
    expect(order).toEqual([1, 2, 3]);
    expect(sleeps).toEqual([450, 450]);
  });

  it('does not wait when the interval has already passed', async () => {
    let clock = 0;
    const sleeps: number[] = [];
    const limit = createLimiter(
      450,
      async (ms) => void sleeps.push(ms),
      () => clock,
    );
    await limit(async () => 1);
    clock = 450;
    await limit(async () => 2);
    expect(sleeps).toEqual([]);
  });

  it('keeps going after a call fails', async () => {
    const limit = createLimiter(0, async () => {});
    await expect(limit(async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(await limit(async () => 'next')).toBe('next');
  });
});

describe('fetchJson', () => {
  it('retries a 429 with Retry-After and strips the key from errors', async () => {
    const sleeps: number[] = [];
    const fake = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'retry-after': '2' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: 1 })));
    const sleep = async (ms: number) => void sleeps.push(ms);
    expect(await fetchJson(fake, URL_WITH_KEY, {}, { limiter: createLimiter(0, sleep), sleep })).toEqual({ ok: 1 });
    expect(sleeps).toContain(2000);
    const failing = vi.fn(async () => new Response('', { status: 500 }));
    const error = await failure(fetchJson(failing, URL_WITH_KEY, {}, { limiter: createLimiter(0, sleep), sleep }));
    expect(error).toBeInstanceOf(ProviderError);
    expect(String(error.message)).not.toContain('SECRET');
    expect(failing).toHaveBeenCalledTimes(5);
  });

  it('backs off 500 ms times 2 to the n between tries, and does not sleep after the last one', async () => {
    const sleeps: number[] = [];
    const sleep = async (ms: number) => void sleeps.push(ms);
    const failing = vi.fn(async () => new Response('', { status: 503 }));
    await failure(fetchJson(failing, 'https://x.test', {}, { limiter: createLimiter(0, sleep), sleep }));
    expect(sleeps).toEqual([500, 1000, 2000, 4000]);
  });

  it('retries a network error, then succeeds', async () => {
    const fake = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(new Response('[1]'));
    const sleeps: number[] = [];
    const sleep = async (ms: number) => void sleeps.push(ms);
    expect(await fetchJson(fake, 'https://x.test', {}, { limiter: createLimiter(0, sleep), sleep })).toEqual([1]);
    expect(sleeps).toEqual([500]);
  });

  it('gives up on a network error with a message that has no key and uses the curly apostrophe', async () => {
    const sleep = async () => {};
    const fake = vi.fn().mockRejectedValue(new TypeError(`fetch failed for ${URL_WITH_KEY}`));
    const error = await failure(
      fetchJson(fake, URL_WITH_KEY, {}, { limiter: createLimiter(0, sleep), sleep, maxTries: 2 }),
    );
    expect(fake).toHaveBeenCalledTimes(2);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error.message).toBe('Couldn’t reach the provider at https://x.test/v2.');
  });

  it('does not retry a 401 or 404 and strips the key', async () => {
    for (const status of [401, 400, 404]) {
      const fake = vi.fn(async () => new Response('', { status }));
      const sleep = vi.fn(async () => {});
      const error = await failure(fetchJson(fake, URL_WITH_KEY, {}, { limiter: createLimiter(0, sleep), sleep }));
      expect(error).toBeInstanceOf(ProviderError);
      expect(error.message).toBe(`The provider at https://x.test/v2 answered with HTTP ${status}.`);
      expect(fake).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    }
  });

  it('passes the request init to fetch', async () => {
    const fake = vi.fn(async () => new Response('{}'));
    const init = { method: 'POST', body: '{"a":1}' };
    await fetchJson(fake, 'https://x.test', init, { limiter: createLimiter(0) });
    expect(fake).toHaveBeenCalledWith('https://x.test', init);
  });

  it('throws a ProviderError for a body that is not JSON', async () => {
    const fake = vi.fn(async () => new Response('<html>'));
    const error = await failure(fetchJson(fake, URL_WITH_KEY, {}, { limiter: createLimiter(0) }));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error.message).toBe('The provider at https://x.test/v2 sent a reply that isn’t valid JSON.');
  });

  it('honours a Retry-After of 60 seconds', async () => {
    const sleeps: number[] = [];
    const sleep = async (ms: number) => void sleeps.push(ms);
    const fake = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'retry-after': '60' } }))
      .mockResolvedValueOnce(new Response('[1]'));
    expect(await fetchJson(fake, URL_WITH_KEY, {}, { limiter: createLimiter(0, sleep), sleep })).toEqual([1]);
    expect(sleeps).toEqual([60000]);
  });

  it('gives up at once on a Retry-After above 60 seconds, without a key in the message', async () => {
    const sleeps: number[] = [];
    const sleep = async (ms: number) => void sleeps.push(ms);
    const fake = vi.fn(async () => new Response('', { status: 429, headers: { 'retry-after': '3600' } }));
    const error = await failure(fetchJson(fake, URL_WITH_KEY, {}, { limiter: createLimiter(0, sleep), sleep }));
    expect(error).toBeInstanceOf(ProviderError);
    expect(error.message).toBe('The provider at https://x.test/v2 asked to wait too long. Try again later.');
    expect(fake).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
  });

  it('cancels the body of a reply it does not read', async () => {
    const cancelled: string[] = [];
    const reply = (status: number) =>
      new Response(
        new ReadableStream({
          start: (controller) => controller.enqueue(new TextEncoder().encode('busy')),
          cancel: () => void cancelled.push(String(status)),
        }),
        { status },
      );
    const fake = vi
      .fn()
      .mockResolvedValueOnce(reply(429))
      .mockResolvedValueOnce(reply(503))
      .mockResolvedValue(reply(404));
    const sleep = async () => {};
    await failure(fetchJson(fake, 'https://x.test', {}, { limiter: createLimiter(0, sleep), sleep }));
    expect(cancelled).toEqual(['429', '503', '404']);
  });

  it('is not masked by a body that cannot be cancelled', async () => {
    const stuck = new Response('busy', { status: 404 });
    vi.spyOn(stuck.body!, 'cancel').mockRejectedValue(new Error('locked'));
    const fake = vi.fn(async () => stuck);
    const error = await failure(fetchJson(fake, 'https://x.test', {}, { limiter: createLimiter(0) }));
    expect(error.message).toBe('The provider at https://x.test answered with HTTP 404.');
  });

  it('retries when the body breaks off mid-read', async () => {
    const broken = new Response('[1');
    vi.spyOn(broken, 'text').mockRejectedValueOnce(new TypeError('terminated'));
    const fake = vi.fn().mockResolvedValueOnce(broken).mockResolvedValueOnce(new Response('[2]'));
    const sleeps: number[] = [];
    const sleep = async (ms: number) => void sleeps.push(ms);
    expect(await fetchJson(fake, 'https://x.test', {}, { limiter: createLimiter(0, sleep), sleep })).toEqual([2]);
    expect(fake).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([500]);
  });

  it('reports a body that keeps breaking off as unreachable, not as invalid JSON', async () => {
    const fake = vi.fn(async () => {
      const broken = new Response('[1');
      vi.spyOn(broken, 'text').mockRejectedValue(new TypeError(`terminated ${URL_WITH_KEY}`));
      return broken;
    });
    const sleep = async () => {};
    const error = await failure(
      fetchJson(fake, URL_WITH_KEY, {}, { limiter: createLimiter(0, sleep), sleep, maxTries: 2 }),
    );
    expect(fake).toHaveBeenCalledTimes(2);
    expect(error.message).toBe('Couldn’t reach the provider at https://x.test/v2.');
  });

  it('hands the raw body to a custom parse', async () => {
    const fake = vi.fn(async () => new Response('{"lamports":12345678901234567890}'));
    const parse = (text: string) => JSON.parse(text.replace(/"lamports":(\d+)/, '"lamports":"$1"'));
    expect(await fetchJson(fake, 'https://x.test', {}, { limiter: createLimiter(0), parse })).toEqual({
      lamports: '12345678901234567890',
    });
  });
});
