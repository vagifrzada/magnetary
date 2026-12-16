import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startModuleJobs } from '../src/jobs';
import { walletChains } from '../src/db/schema';
import { createCryptoModule } from '../src/modules/crypto';
import { priceId } from '../src/modules/crypto/prices';
import { moduleDepsOf } from '../src/modules/runtime';
import { resetDb, testDeps, testScope } from './helpers';
import { seedWallet } from './wallet-fixtures';

type Schedule = NonNullable<Parameters<typeof startModuleJobs>[1]['schedule']>;
type Registered = { expression: string; fn: () => Promise<void>; options: { timezone: string } };

function recorder() {
  const registered: Registered[] = [];
  const schedule: Schedule = (expression, fn, options) => {
    registered.push({ expression, fn, options });
  };
  return { registered, schedule };
}

const fakeCrypto = () => ({
  queue: { enqueue: vi.fn<(walletId: string) => void>(), enqueueAll: vi.fn<() => void>() },
  prices: {
    current: vi.fn(async () => new Map<string, number>()),
    historical: vi.fn(async () => new Map<string, number>()),
  },
});

/** The crypto module's jobs, started the way the server starts them, with the given fake queue and prices. */
async function start(crypto: ReturnType<typeof fakeCrypto>, schedule: Schedule, timezone = 'Asia/Baku') {
  const deps = moduleDepsOf(await testDeps(), [createCryptoModule(crypto)]);
  await startModuleJobs(deps, { timezone, schedule });
}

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

let errorLog: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  await resetDb((await testDeps()).db);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the crypto module jobs', () => {
  it('registers the wallet sync every six hours and the price refresh hourly, in the given time zone', async () => {
    const { registered, schedule } = recorder();
    await start(fakeCrypto(), schedule);
    expect(registered.map(({ expression, options }) => [expression, options])).toEqual([
      ['0 */6 * * *', { timezone: 'Asia/Baku' }],
      ['7 * * * *', { timezone: 'Asia/Baku' }],
    ]);
  });

  it('rejects when registering a schedule throws, so the caller can report it', async () => {
    const schedule: Schedule = () => {
      throw new Error('Invalid time zone specified');
    };
    await expect(start(fakeCrypto(), schedule)).rejects.toThrow('Invalid time zone specified');
  });

  it('queues every non-archived wallet on the six hour tick', async () => {
    const crypto = fakeCrypto();
    const { registered, schedule } = recorder();
    await start(crypto, schedule);
    await registered[0]!.fn();
    expect(crypto.queue.enqueueAll).toHaveBeenCalledTimes(1);
  });

  it('re-prices the held tokens on the hourly tick', async () => {
    await seedWallet((await testDeps()).db, { tokens: [{ token: 'native', symbol: 'SOL' }] });
    const crypto = fakeCrypto();
    const { registered, schedule } = recorder();
    await start(crypto, schedule);
    await registered[1]!.fn();
    expect(crypto.prices.current).toHaveBeenCalledWith([priceId('solana', 'native')]);
  });

  it('logs a failing price refresh as [jobs] crypto/price refresh failed: and does not reject', async () => {
    await seedWallet((await testDeps()).db, { tokens: [{ token: 'native', symbol: 'SOL' }] });
    const crypto = fakeCrypto();
    const failure = new Error('llama is down');
    crypto.prices.current.mockRejectedValue(failure);
    const { registered, schedule } = recorder();
    await start(crypto, schedule);
    errorLog.mockClear();
    await expect(registered[1]!.fn()).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith('[jobs] crypto/price refresh failed:', failure);
  });

  it('at startup queues only wallets with unfinished history or an unfinished run, never archived ones', async () => {
    const { db } = await testDeps();
    const midBackfill = await addChain(db, 'backfill', { status: 'ok', historyDone: false });
    const queued = await addChain(db, 'queued', { status: 'queued', historyDone: true });
    const syncing = await addChain(db, 'syncing', { status: 'syncing', historyDone: true });
    await addChain(db, 'finished', { status: 'ok', historyDone: true });
    await addChain(db, 'failed', { status: 'error', historyDone: true });
    await addChain(db, 'archived', { status: 'syncing', historyDone: false }, true);
    const crypto = fakeCrypto();
    await start(crypto, recorder().schedule);

    expect(crypto.queue.enqueue.mock.calls.map(([id]) => id).sort()).toEqual([midBackfill, queued, syncing].sort());
    expect(crypto.queue.enqueueAll).not.toHaveBeenCalled();
  });

  it('queues a wallet once even when it has several unfinished chains', async () => {
    const { db } = await testDeps();
    const id = await addChain(db, 'two', { status: 'queued', historyDone: false });
    await db
      .insert(walletChains)
      .values({ userId: (await testScope()).userId, walletId: id, chain: 'ethereum', status: 'queued' });
    const crypto = fakeCrypto();
    await start(crypto, recorder().schedule);
    expect(crypto.queue.enqueue.mock.calls).toEqual([[id]]);
  });

  it('settles the chains a restart left waiting on boot, by whether the jobs run', async () => {
    const { db } = await testDeps();
    const id = await addChain(db, 'crashed', { status: 'syncing', historyDone: true });
    const deps = moduleDepsOf(await testDeps(), [createCryptoModule(fakeCrypto())]);
    const statusOf = async () => (await db.select().from(walletChains).where(eq(walletChains.walletId, id)))[0]!.status;
    await deps.modules[0]!.onBoot!(deps, { jobsEnabled: true });
    expect(await statusOf()).toBe('queued');
    await deps.modules[0]!.onBoot!(deps, { jobsEnabled: false });
    expect(await statusOf()).toBe('error');
  });
});
