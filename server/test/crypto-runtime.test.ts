import { afterEach, describe, expect, it, vi } from 'vitest';
import { cryptoRuntime } from '../src/modules/crypto/runtime';
import { moduleDepsOf } from '../src/modules/runtime';
import type { ModuleEnv } from '../src/modules/types';
import { testDeps } from './helpers';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Deps on a database of their own, since a runtime is built once per database and nothing here reaches it. */
async function depsWith(fetchImpl: typeof fetch, env: ModuleEnv = {}) {
  const deps = await testDeps({ fetchImpl, env });
  return moduleDepsOf({ ...deps, db: {} as typeof deps.db }, []);
}

describe('cryptoRuntime', () => {
  it('builds one runtime per database, so the router, the jobs and the boot hook share a queue', async () => {
    const deps = await depsWith(vi.fn<typeof fetch>());
    expect(cryptoRuntime(deps)).toBe(cryptoRuntime(deps));
    expect(cryptoRuntime(deps).queue).toBe(cryptoRuntime(deps).queue);
    const other = await depsWith(vi.fn<typeof fetch>());
    expect(cryptoRuntime(other)).not.toBe(cryptoRuntime(deps));
  });

  it('prices through the LLAMA_URL of its env and gives every provider call a 30 second timeout', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({ coins: { 'coingecko:x': { price: 2 } } }));
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const deps = await depsWith(fetchImpl, { LLAMA_URL: 'http://llama.test' });
    const prices = await cryptoRuntime(deps).prices.current(['coingecko:x']);
    expect(prices.get('coingecko:x')).toBe(2);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe('http://llama.test/prices/current/coingecko:x');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(timeout).toHaveBeenCalledWith(30_000);
  });
});
