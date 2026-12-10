import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixedClock } from '../src/clock';
import { priceId } from '../src/crypto/prices';
import { accounts, fxRates, networthSnapshots, transactions, walletChains } from '../src/db/schema';
import { startJobs, takeSnapshot, withTimeout } from '../src/jobs';
import { createRateBook } from '../src/fx/ratebook';
import { resetDb, testDeps } from './helpers';
import { seedWallet } from './wallet-fixtures';

const TODAY = '2026-12-08';
const cbarXml = readFileSync(new URL('./fixtures/cbar-2026-12-04.xml', import.meta.url), 'utf8');

const RATES: Record<string, number> = { USD: 1.7, EUR: 1.8, GEL: 0.65, GBP: 2.2, RUB: 0.02, TRY: 0.03 };

/** Answers valyuta.com the way the real API does, one currency per request. */
const valyutaFetch = () =>
  vi.fn<typeof fetch>(async (input) => {
    const code = String(input).split('/')[5];
    return new Response(JSON.stringify({ body: [{ from: code, to: 'AZN', result: RATES[code], date: TODAY, source: 'cbar' }], code: 200 }));
  });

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

async function addAccount(db: Awaited<ReturnType<typeof testDeps>>['db'], values: Partial<typeof accounts.$inferInsert> = {}) {
  const [row] = await db
    .insert(accounts)
    .values({ name: 'Kapital', type: 'bank', currency: 'USD', openingBalanceMinor: 12000, openedOn: '2026-01-01', ...values })
    .returning();
  return row!;
}

let log: ReturnType<typeof vi.spyOn>;
let errorLog: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('takeSnapshot', () => {
  const rates = createRateBook([{ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 }]);

  it('stores the total of non-archived accounts in USD with crypto at 0', async () => {
    const { db } = await testDeps();
    await addAccount(db, { openingBalanceMinor: 12000 });
    await addAccount(db, { name: 'Cash AZN', currency: 'AZN', type: 'cash', openingBalanceMinor: 17000 });
    await takeSnapshot(db, rates, TODAY);
    expect(await db.select().from(networthSnapshots)).toEqual([
      { date: TODAY, totalUsdMinor: 22000, banksUsdMinor: 22000, cryptoUsdMinor: 0 },
    ]);
  });

  it('stores the wallets\' crypto value on its own and adds it to the total, not to the banks', async () => {
    const { db } = await testDeps();
    await addAccount(db, { openingBalanceMinor: 12000 });
    const walletId = await seedWallet(db, {
      tokens: [
        { token: 'usdc', symbol: 'USDC', valueUsdMinor: 10000 },
        { token: 'spam', symbol: 'SPAM', valueUsdMinor: null },
      ],
    });
    await seedWallet(db, {
      label: 'Old',
      family: 'evm',
      address: '0x0000000000000000000000000000000000000001',
      archived: true,
      tokens: [{ token: 'native', symbol: 'ETH', valueUsdMinor: 99999 }],
    });
    // Income recorded against a wallet is not bank money.
    await db.insert(transactions).values({ accountId: walletId, kind: 'income', amountMinor: 50000, date: '2026-12-02' });
    await takeSnapshot(db, rates, TODAY);
    expect(await db.select().from(networthSnapshots)).toEqual([
      { date: TODAY, totalUsdMinor: 22000, banksUsdMinor: 12000, cryptoUsdMinor: 10000 },
    ]);
  });

  it('adds the transactions to the opening balance', async () => {
    const { db } = await testDeps();
    const account = await addAccount(db, { openingBalanceMinor: 0, currency: 'AZN' });
    await db.insert(transactions).values({ accountId: account.id, kind: 'income', amountMinor: 34000, date: '2026-12-02' });
    await takeSnapshot(db, rates, TODAY);
    const [row] = await db.select().from(networthSnapshots);
    expect(row.totalUsdMinor).toBe(20000);
  });

  it('leaves out archived accounts', async () => {
    const { db } = await testDeps();
    await addAccount(db, { openingBalanceMinor: 5000 });
    await addAccount(db, { name: 'Old', openingBalanceMinor: 99999, archived: true });
    await takeSnapshot(db, rates, TODAY);
    const [row] = await db.select().from(networthSnapshots);
    expect([row.totalUsdMinor, row.banksUsdMinor]).toEqual([5000, 5000]);
  });

  it('twice on the same day leaves one row holding the latest value', async () => {
    const { db } = await testDeps();
    const account = await addAccount(db, { openingBalanceMinor: 5000 });
    await takeSnapshot(db, rates, TODAY);
    await db.update(accounts).set({ openingBalanceMinor: 7000 }).where(eq(accounts.id, account.id));
    await takeSnapshot(db, rates, TODAY);
    const rows = await db.select().from(networthSnapshots);
    expect(rows).toHaveLength(1);
    expect(rows[0].totalUsdMinor).toBe(7000);
  });

  it('keeps earlier days and adds one row per day', async () => {
    const { db } = await testDeps();
    await addAccount(db);
    await takeSnapshot(db, rates, '2026-12-07');
    await takeSnapshot(db, rates, TODAY);
    expect((await db.select().from(networthSnapshots)).map((r) => r.date).sort()).toEqual(['2026-12-07', TODAY]);
  });

  it('stores 0 when there are no accounts', async () => {
    const { db } = await testDeps();
    await takeSnapshot(db, createRateBook([]), TODAY);
    expect(await db.select().from(networthSnapshots)).toEqual([
      { date: TODAY, totalUsdMinor: 0, banksUsdMinor: 0, cryptoUsdMinor: 0 },
    ]);
  });

  it('rejects with rates_missing and writes nothing when an account needs a rate that is missing', async () => {
    const { db } = await testDeps();
    await addAccount(db, { currency: 'EUR' });
    await expect(takeSnapshot(db, rates, TODAY)).rejects.toMatchObject({ code: 'rates_missing' });
    expect(await db.select().from(networthSnapshots)).toEqual([]);
  });
});

describe('startJobs', () => {
  it('registers both schedules in Asia/Baku', async () => {
    const deps = await testDeps({ fetchImpl: valyutaFetch() });
    const { registered, schedule } = recorder();
    await startJobs(deps, schedule);
    expect(registered.map(({ expression, options }) => [expression, options])).toEqual([
      ['15 10 * * *', { timezone: 'Asia/Baku' }],
      ['55 23 * * *', { timezone: 'Asia/Baku' }],
    ]);
  });

  it('stores the rates for today, then writes today\'s snapshot, once at startup', async () => {
    const deps = await testDeps({ fetchImpl: valyutaFetch() });
    await addAccount(deps.db, { currency: 'AZN', openingBalanceMinor: 17000 });
    await startJobs(deps, recorder().schedule);
    const stored = await deps.db.select().from(fxRates);
    expect(stored).toHaveLength(6);
    expect(stored.every((row) => row.date === TODAY)).toBe(true);
    expect(await deps.db.select().from(networthSnapshots)).toEqual([
      { date: TODAY, totalUsdMinor: 10000, banksUsdMinor: 10000, cryptoUsdMinor: 0 },
    ]);
  });

  it('logs which source the rates came from', async () => {
    const deps = await testDeps({ fetchImpl: valyutaFetch() });
    await startJobs(deps, recorder().schedule);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/\[jobs\].*rates.*2026-12-08.*valyuta/));
  });

  it('logs cbar when valyuta.com fails and CBAR answers', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes('valyuta.com')) return new Response('nope', { status: 500 });
      return new Response(cbarXml.replace('04.12.2026', '08.12.2026'));
    });
    const deps = await testDeps({ fetchImpl });
    await startJobs(deps, recorder().schedule);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/\[jobs\].*rates.*cbar/));
    expect(await deps.db.select().from(fxRates)).toHaveLength(6);
  });

  it('skips the fetch when there is already a rate row for today, and still takes the snapshot', async () => {
    const fetchImpl = valyutaFetch();
    const deps = await testDeps({ fetchImpl });
    await deps.db.insert(fxRates).values({ date: TODAY, code: 'USD', aznPerUnit: 1.7 });
    await addAccount(deps.db, { openingBalanceMinor: 3000 });
    await startJobs(deps, recorder().schedule);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect((await deps.db.select().from(networthSnapshots)).map((r) => r.totalUsdMinor)).toEqual([3000]);
  });

  it('fetches when the stored rates are from an earlier day only', async () => {
    const fetchImpl = valyutaFetch();
    const deps = await testDeps({ fetchImpl });
    await deps.db.insert(fxRates).values({ date: '2026-12-07', code: 'USD', aznPerUnit: 1.7 });
    await startJobs(deps, recorder().schedule);
    expect(fetchImpl).toHaveBeenCalled();
  });

  it('logs a failing fetch, still resolves, and still takes a snapshot from the rates already stored', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new Error('network down');
    });
    const deps = await testDeps({ fetchImpl });
    await deps.db.insert(fxRates).values({ date: '2026-12-07', code: 'USD', aznPerUnit: 1.7 });
    await addAccount(deps.db, { openingBalanceMinor: 3000 });
    await expect(startJobs(deps, recorder().schedule)).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith(expect.stringMatching(/^\[jobs\] rates/), expect.any(Error));
    expect((await deps.db.select().from(networthSnapshots)).map((r) => r.totalUsdMinor)).toEqual([3000]);
  });

  it('logs a failing snapshot and still resolves', async () => {
    const fetchImpl = valyutaFetch();
    const deps = await testDeps({ fetchImpl });
    // A rate row for today skips the sync, so the EUR account has no rate to be valued with.
    await deps.db.insert(fxRates).values({ date: TODAY, code: 'USD', aznPerUnit: 1.7 });
    await addAccount(deps.db, { currency: 'EUR' });
    await expect(startJobs(deps, recorder().schedule)).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith(expect.stringMatching(/^\[jobs\] snapshot/), expect.any(Error));
    expect(await deps.db.select().from(networthSnapshots)).toEqual([]);
  });

  it('gives a hung upstream 10 seconds at most: every fetch carries an abort signal', async () => {
    const fetchImpl = valyutaFetch();
    const deps = await testDeps({ fetchImpl });
    await startJobs(deps, recorder().schedule);
    expect(fetchImpl.mock.calls.length).toBeGreaterThan(0);
    for (const [, init] of fetchImpl.mock.calls) expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('resolves and logs when the upstream never answers and the timeout fires', async () => {
    const fetchImpl = neverResolves();
    const deps = await testDeps({ fetchImpl });
    await expect(startJobs(deps, recorder().schedule, { fetchTimeoutMs: 20 })).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith(expect.stringMatching(/^\[jobs\] rates/), expect.any(Error));
    // valyuta.com (6 requests), then CBAR (1 request), each cut off.
    expect(fetchImpl).toHaveBeenCalledTimes(7);
    expect(await deps.db.select().from(fxRates)).toEqual([]);
  });

  it('rejects when registering a schedule throws, so the caller can report it', async () => {
    const deps = await testDeps({ fetchImpl: valyutaFetch() });
    const schedule: NonNullable<Schedule> = () => {
      throw new Error('Invalid time zone specified');
    };
    await expect(startJobs(deps, schedule)).rejects.toThrow('Invalid time zone specified');
  });

  describe('rates retry on a first run', () => {
    /** Fails like a network outage until `state.online` is set, then answers like valyuta.com. */
    function flaky() {
      const state = { online: false };
      const working = valyutaFetch();
      const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
        if (!state.online) throw new Error('network down');
        return working(input, init);
      });
      return { state, fetchImpl };
    }

    /** A schedule that records its registrations and hands out a task whose `stop` can be checked. */
    function stoppable() {
      const registered: Registered[] = [];
      const stops: Array<ReturnType<typeof vi.fn>> = [];
      const schedule: NonNullable<Schedule> = (expression, fn, options) => {
        registered.push({ expression, fn, options });
        const stop = vi.fn();
        stops.push(stop);
        return { stop };
      };
      return { registered, stops, schedule };
    }

    it('registers a 5 minute retry in Asia/Baku when no rate row exists after the startup sync', async () => {
      const { fetchImpl } = flaky();
      const deps = await testDeps({ fetchImpl });
      const { registered, schedule } = recorder();
      await startJobs(deps, schedule);
      expect(registered.map(({ expression, options }) => [expression, options])).toEqual([
        ['15 10 * * *', { timezone: 'Asia/Baku' }],
        ['55 23 * * *', { timezone: 'Asia/Baku' }],
        ['*/5 * * * *', { timezone: 'Asia/Baku' }],
      ]);
    });

    it('registers no retry when the startup sync stored rates', async () => {
      const deps = await testDeps({ fetchImpl: valyutaFetch() });
      const { registered, schedule } = recorder();
      await startJobs(deps, schedule);
      expect(registered).toHaveLength(2);
    });

    it('registers no retry when older rates are already stored', async () => {
      const { fetchImpl } = flaky();
      const deps = await testDeps({ fetchImpl });
      await deps.db.insert(fxRates).values({ date: '2026-12-07', code: 'USD', aznPerUnit: 1.7 });
      const { registered, schedule } = recorder();
      await startJobs(deps, schedule);
      expect(registered).toHaveLength(2);
    });

    it('keeps trying on each tick, stores the rates once the network is back, then stops', async () => {
      const { state, fetchImpl } = flaky();
      const deps = await testDeps({ fetchImpl });
      const { registered, stops, schedule } = stoppable();
      await startJobs(deps, schedule);
      const retry = registered[2]!.fn;

      errorLog.mockClear();
      await retry();
      expect(errorLog).toHaveBeenCalledWith(expect.stringMatching(/^\[jobs\] rates/), expect.any(Error));
      expect(await deps.db.select().from(fxRates)).toEqual([]);
      expect(stops[2]).not.toHaveBeenCalled();

      state.online = true;
      await retry();
      expect(await deps.db.select().from(fxRates)).toHaveLength(6);
      expect(stops[2]).not.toHaveBeenCalled();

      fetchImpl.mockClear();
      await retry();
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(stops[2]).toHaveBeenCalledTimes(1);
    });

    it('does not fetch again when the daily job already stored the rates', async () => {
      const { state, fetchImpl } = flaky();
      const deps = await testDeps({ fetchImpl });
      const { registered, schedule } = recorder();
      await startJobs(deps, schedule);
      state.online = true;
      await registered[0]!.fn();
      fetchImpl.mockClear();
      await expect(registered[2]!.fn()).resolves.toBeUndefined();
      expect(fetchImpl).not.toHaveBeenCalled();
    });
  });

  describe('scheduled callbacks', () => {
    it('the rates job fetches today\'s rates and logs the source', async () => {
      const clock = fixedClock(TODAY);
      const deps = await testDeps({ clock, fetchImpl: valyutaFetch() });
      await deps.db.insert(fxRates).values({ date: TODAY, code: 'USD', aznPerUnit: 1.7 }); // so startup skips the sync
      const fetchImpl = valyutaFetch();
      const { registered, schedule } = recorder();
      await startJobs({ ...deps, fetchImpl }, schedule);
      expect(fetchImpl).not.toHaveBeenCalled();

      clock.advance(24 * 60 * 60 * 1000); // the job reads the date when it fires
      log.mockClear();
      await registered[0].fn();
      expect(fetchImpl).toHaveBeenCalled();
      expect(fetchImpl.mock.calls[0][0]).toContain('2026-12-09');
      expect(log).toHaveBeenCalledWith(expect.stringMatching(/\[jobs\].*rates.*valyuta/));
    });

    it('the snapshot job writes the snapshot for the date it fires on', async () => {
      const clock = fixedClock(TODAY);
      const deps = await testDeps({ clock, fetchImpl: valyutaFetch() });
      await addAccount(deps.db, { openingBalanceMinor: 4000 });
      const { registered, schedule } = recorder();
      await startJobs(deps, schedule);
      clock.advance(24 * 60 * 60 * 1000);
      await registered[1].fn();
      expect((await deps.db.select().from(networthSnapshots)).map((r) => r.date).sort()).toEqual([TODAY, '2026-12-09']);
    });

    it('the rates job logs a failure and resolves', async () => {
      const fetchImpl = vi.fn<typeof fetch>(async () => {
        throw new Error('network down');
      });
      const deps = await testDeps({ fetchImpl });
      const { registered, schedule } = recorder();
      await startJobs(deps, schedule);
      errorLog.mockClear();
      await expect(registered[0].fn()).resolves.toBeUndefined();
      expect(errorLog).toHaveBeenCalledWith(expect.stringMatching(/^\[jobs\] rates/), expect.any(Error));
    });

    it('the snapshot job logs a failure and resolves', async () => {
      const deps = await testDeps({ fetchImpl: valyutaFetch() });
      const { registered, schedule } = recorder();
      await startJobs(deps, schedule);
      await addAccount(deps.db, { currency: 'EUR', openingBalanceMinor: 100 });
      await deps.db.delete(fxRates).where(eq(fxRates.code, 'EUR'));
      errorLog.mockClear();
      await expect(registered[1].fn()).resolves.toBeUndefined();
      expect(errorLog).toHaveBeenCalledWith(expect.stringMatching(/^\[jobs\] snapshot/), expect.any(Error));
    });
  });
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
    const deps = await testDeps({ fetchImpl: valyutaFetch() });
    const { registered, schedule } = recorder();
    await startJobs(deps, schedule, { crypto: fakeCrypto() });
    expect(registered.map(({ expression, options }) => [expression, options])).toEqual([
      ['15 10 * * *', { timezone: 'Asia/Baku' }],
      ['55 23 * * *', { timezone: 'Asia/Baku' }],
      ['0 */6 * * *', { timezone: 'Asia/Baku' }],
      ['7 * * * *', { timezone: 'Asia/Baku' }],
    ]);
  });

  it('queues every non-archived wallet on the six hour tick', async () => {
    const deps = await testDeps({ fetchImpl: valyutaFetch() });
    const crypto = fakeCrypto();
    const { registered, schedule } = recorder();
    await startJobs(deps, schedule, { crypto });
    await registered[2]!.fn();
    expect(crypto.queue.enqueueAll).toHaveBeenCalledTimes(1);
  });

  it('re-prices the held tokens on the hourly tick', async () => {
    const deps = await testDeps({ fetchImpl: valyutaFetch() });
    await seedWallet(deps.db, { tokens: [{ token: 'native', symbol: 'SOL' }] });
    const crypto = fakeCrypto();
    const { registered, schedule } = recorder();
    await startJobs(deps, schedule, { crypto });
    await registered[3]!.fn();
    expect(crypto.prices.current).toHaveBeenCalledWith([priceId('solana', 'native')]);
  });

  it('logs a failing price refresh and does not reject', async () => {
    const deps = await testDeps({ fetchImpl: valyutaFetch() });
    await seedWallet(deps.db, { tokens: [{ token: 'native', symbol: 'SOL' }] });
    const crypto = fakeCrypto();
    crypto.prices.current.mockRejectedValue(new Error('llama is down'));
    const { registered, schedule } = recorder();
    await startJobs(deps, schedule, { crypto });
    errorLog.mockClear();
    await expect(registered[3]!.fn()).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith(expect.stringMatching(/^\[jobs\] price refresh/), expect.any(Error));
  });

  it('at startup queues only wallets with unfinished history or an unfinished run, never archived ones', async () => {
    const deps = await testDeps({ fetchImpl: valyutaFetch() });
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
    const deps = await testDeps({ fetchImpl: valyutaFetch() });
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
