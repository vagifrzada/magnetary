import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { priceId } from '../src/crypto/prices';
import { walletChains } from '../src/db/schema';
import { startJobs, withTimeout } from '../src/jobs';
import { resetDb, testDeps } from './helpers';
import { seedWallet } from './wallet-fixtures';

const neverResolves = () =>
  vi.fn<typeof fetch>(
    (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      }),
  );

type Schedule = Parameters<typeof startJobs>[1];
type Registered = { expression: string; fn: () => Promise<void>; options: { timezone: string } };

function recorder() {
  const registered: Registered[] = [];
  const schedule: NonNullable<Schedule> = (expression, fn, options) => {
    registered.push({ expression, fn, options });
  };
  return { registered, schedule };
}

let errorLog: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('startJobs with crypto', () => {
  const fakeCrypto = () => ({
    queue: { enqueue: vi.fn<(walletId: string) => void>(), enqueueAll: vi.fn<() => void>() },
    prices: { current: vi.fn(async () => new Map<string, number>()), historical: vi.fn(async () => new Map<string, number>()) },
  });

  async function addChain(
    db: Awaited<ReturnType<typeof testDeps>>['db'],
    label: string,
    chain: { status: 'queued' | 'syncing' | 'ok' | 'error'; historyDone: boolean },
    archived = false,
  ) {
    const id = await seedWallet(db, { label, address: `addr-${label}`, archived });
    await db.update(walletChains).set(chain).where(eq(walletChains.walletId, id));
    return id;
  }

  it('registers the wallet sync every six hours and the price refresh hourly, in Asia/Baku', async () => {
    const deps = await testDeps();
    const { registered, schedule } = recorder();
    await startJobs(deps, schedule, { crypto: fakeCrypto() });
    expect(registered.map(({ expression, options }) => [expression, options])).toEqual([
      ['0 */6 * * *', { timezone: 'Asia/Baku' }],
      ['7 * * * *', { timezone: 'Asia/Baku' }],
    ]);
  });

  it('rejects when registering a schedule throws, so the caller can report it', async () => {
    const deps = await testDeps();
    const schedule: NonNullable<Schedule> = () => {
      throw new Error('Invalid time zone specified');
    };
    await expect(startJobs(deps, schedule, { crypto: fakeCrypto() })).rejects.toThrow('Invalid time zone specified');
  });

  it('queues every non-archived wallet on the six hour tick', async () => {
    const deps = await testDeps();
    const crypto = fakeCrypto();
    const { registered, schedule } = recorder();
    await startJobs(deps, schedule, { crypto });
    await registered[0]!.fn();
    expect(crypto.queue.enqueueAll).toHaveBeenCalledTimes(1);
  });

  it('re-prices the held tokens on the hourly tick', async () => {
    const deps = await testDeps();
    await seedWallet(deps.db, { tokens: [{ token: 'native', symbol: 'SOL' }] });
    const crypto = fakeCrypto();
    const { registered, schedule } = recorder();
    await startJobs(deps, schedule, { crypto });
    await registered[1]!.fn();
    expect(crypto.prices.current).toHaveBeenCalledWith([priceId('solana', 'native')]);
  });

  it('logs a failing price refresh and does not reject', async () => {
    const deps = await testDeps();
    await seedWallet(deps.db, { tokens: [{ token: 'native', symbol: 'SOL' }] });
    const crypto = fakeCrypto();
    crypto.prices.current.mockRejectedValue(new Error('llama is down'));
    const { registered, schedule } = recorder();
    await startJobs(deps, schedule, { crypto });
    errorLog.mockClear();
    await expect(registered[1]!.fn()).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith(expect.stringMatching(/^\[jobs\] price refresh/), expect.any(Error));
  });

  it('at startup queues only wallets with unfinished history or an unfinished run, never archived ones', async () => {
    const deps = await testDeps();
    const midBackfill = await addChain(deps.db, 'backfill', { status: 'ok', historyDone: false });
    const queued = await addChain(deps.db, 'queued', { status: 'queued', historyDone: true });
    const syncing = await addChain(deps.db, 'syncing', { status: 'syncing', historyDone: true });
    await addChain(deps.db, 'finished', { status: 'ok', historyDone: true });
    await addChain(deps.db, 'failed', { status: 'error', historyDone: true });
    await addChain(deps.db, 'archived', { status: 'syncing', historyDone: false }, true);
    const crypto = fakeCrypto();
    await startJobs(deps, recorder().schedule, { crypto });

    expect(crypto.queue.enqueue.mock.calls.map(([id]) => id).sort()).toEqual([midBackfill, queued, syncing].sort());
    expect(crypto.queue.enqueueAll).not.toHaveBeenCalled();
  });

  it('queues a wallet once even when it has several unfinished chains', async () => {
    const deps = await testDeps();
    const id = await addChain(deps.db, 'two', { status: 'queued', historyDone: false });
    await deps.db.insert(walletChains).values({ walletId: id, chain: 'ethereum', status: 'queued' });
    const crypto = fakeCrypto();
    await startJobs(deps, recorder().schedule, { crypto });
    expect(crypto.queue.enqueue.mock.calls).toEqual([[id]]);
  });
});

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
  });
});
