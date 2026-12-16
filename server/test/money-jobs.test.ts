import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixedClock } from '../src/clock';
import { accounts, fxRates, networthSnapshots, transactions, userSettings } from '../src/db/schema';
import { startModuleJobs } from '../src/jobs';
import { moneyModule } from '../src/modules/money';
import { createRateBook } from '../src/modules/money/fx/ratebook';
import { takeSnapshot } from '../src/modules/money/networth/snapshot';
import { moduleDepsOf } from '../src/modules/runtime';
import { resetDb, testDeps, testScope } from './helpers';
import { seedWallet } from './wallet-fixtures';

const TODAY = '2026-12-08';
const cbarXml = readFileSync(new URL('./fixtures/cbar-2026-12-04.xml', import.meta.url), 'utf8');

const RATES: Record<string, number> = { USD: 1.7, EUR: 1.8, GEL: 0.65, GBP: 2.2, RUB: 0.02, TRY: 0.03 };

/** Answers valyuta.com the way the real API does, one currency per request. */
const valyutaFetch = () =>
  vi.fn<typeof fetch>(async (input) => {
    const code = String(input).split('/')[5];
    return new Response(
      JSON.stringify({
        body: [{ from: code, to: 'AZN', result: RATES[code], date: TODAY, source: 'cbar' }],
        code: 200,
      }),
    );
  });

const neverResolves = () =>
  vi.fn<typeof fetch>(
    (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      }),
  );

type Schedule = NonNullable<Parameters<typeof startModuleJobs>[1]['schedule']>;
type Registered = { expression: string; fn: () => Promise<void>; options: { timezone: string } };

function recorder() {
  const registered: Registered[] = [];
  const schedule: Schedule = (expression, fn, options) => {
    registered.push({ expression, fn, options });
  };
  return { registered, schedule };
}

/** Runs the money module's jobs the way the server does: registers them, then runs each `atStart` once. */
const startMoneyJobs = (deps: Awaited<ReturnType<typeof testDeps>>, schedule: Schedule) =>
  startModuleJobs(moduleDepsOf(deps, [moneyModule]), { timezone: 'Asia/Baku', schedule });

async function addAccount(
  db: Awaited<ReturnType<typeof testDeps>>['db'],
  values: Partial<typeof accounts.$inferInsert> = {},
) {
  const [row] = await db
    .insert(accounts)
    .values({
      userId: (await testScope()).userId,
      name: 'Kapital',
      type: 'bank',
      currency: 'USD',
      openingBalanceMinor: 12000,
      openedOn: '2026-01-01',
      ...values,
    })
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
    await takeSnapshot(await testScope(), rates, TODAY);
    expect(await db.select().from(networthSnapshots)).toEqual([
      {
        userId: (await testScope()).userId,
        date: TODAY,
        totalUsdMinor: 22000,
        banksUsdMinor: 22000,
        cryptoUsdMinor: 0,
      },
    ]);
  });

  it("stores the wallets' crypto value on its own and adds it to the total, not to the banks", async () => {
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
    await db.insert(transactions).values({
      userId: (await testScope()).userId,
      accountId: walletId,
      kind: 'income',
      amountMinor: 50000,
      date: '2026-12-02',
    });
    await takeSnapshot(await testScope(), rates, TODAY);
    expect(await db.select().from(networthSnapshots)).toEqual([
      {
        userId: (await testScope()).userId,
        date: TODAY,
        totalUsdMinor: 22000,
        banksUsdMinor: 12000,
        cryptoUsdMinor: 10000,
      },
    ]);
  });

  it('adds the transactions to the opening balance', async () => {
    const { db } = await testDeps();
    const account = await addAccount(db, { openingBalanceMinor: 0, currency: 'AZN' });
    await db.insert(transactions).values({
      userId: (await testScope()).userId,
      accountId: account.id,
      kind: 'income',
      amountMinor: 34000,
      date: '2026-12-02',
    });
    await takeSnapshot(await testScope(), rates, TODAY);
    const [row] = await db.select().from(networthSnapshots);
    expect(row.totalUsdMinor).toBe(20000);
  });

  it('leaves out archived accounts', async () => {
    const { db } = await testDeps();
    await addAccount(db, { openingBalanceMinor: 5000 });
    await addAccount(db, { name: 'Old', openingBalanceMinor: 99999, archived: true });
    await takeSnapshot(await testScope(), rates, TODAY);
    const [row] = await db.select().from(networthSnapshots);
    expect([row.totalUsdMinor, row.banksUsdMinor]).toEqual([5000, 5000]);
  });

  it('twice on the same day leaves one row holding the latest value', async () => {
    const { db } = await testDeps();
    const account = await addAccount(db, { openingBalanceMinor: 5000 });
    await takeSnapshot(await testScope(), rates, TODAY);
    await db.update(accounts).set({ openingBalanceMinor: 7000 }).where(eq(accounts.id, account.id));
    await takeSnapshot(await testScope(), rates, TODAY);
    const rows = await db.select().from(networthSnapshots);
    expect(rows).toHaveLength(1);
    expect(rows[0].totalUsdMinor).toBe(7000);
  });

  it('keeps earlier days and adds one row per day', async () => {
    const { db } = await testDeps();
    await addAccount(db);
    await takeSnapshot(await testScope(), rates, '2026-12-07');
    await takeSnapshot(await testScope(), rates, TODAY);
    expect((await db.select().from(networthSnapshots)).map((r) => r.date).sort()).toEqual(['2026-12-07', TODAY]);
  });

  it('stores 0 when there are no accounts', async () => {
    const { db } = await testDeps();
    await takeSnapshot(await testScope(), createRateBook([]), TODAY);
    expect(await db.select().from(networthSnapshots)).toEqual([
      { userId: (await testScope()).userId, date: TODAY, totalUsdMinor: 0, banksUsdMinor: 0, cryptoUsdMinor: 0 },
    ]);
  });

  it('rejects with rates_missing and writes nothing when an account needs a rate that is missing', async () => {
    const { db } = await testDeps();
    await addAccount(db, { currency: 'EUR' });
    await expect(takeSnapshot(await testScope(), rates, TODAY)).rejects.toMatchObject({ code: 'rates_missing' });
    expect(await db.select().from(networthSnapshots)).toEqual([]);
  });
});

describe('the money jobs', () => {
  it('registers the rates sync, the rates retry and the snapshot check in Asia/Baku, in that order', async () => {
    const deps = await testDeps({ fetchImpl: valyutaFetch() });
    const { registered, schedule } = recorder();
    await startMoneyJobs(deps, schedule);
    expect(registered.map(({ expression, options }) => [expression, options])).toEqual([
      ['15 10 * * *', { timezone: 'Asia/Baku' }],
      ['*/5 * * * *', { timezone: 'Asia/Baku' }],
      ['*/5 * * * *', { timezone: 'Asia/Baku' }],
    ]);
  });

  it("stores the rates for today, then writes today's snapshot, once at startup", async () => {
    const deps = await testDeps({ fetchImpl: valyutaFetch() });
    await addAccount(deps.db, { currency: 'AZN', openingBalanceMinor: 17000 });
    await startMoneyJobs(deps, recorder().schedule);
    const stored = await deps.db.select().from(fxRates);
    expect(stored).toHaveLength(6);
    expect(stored.every((row) => row.date === TODAY)).toBe(true);
    expect(await deps.db.select().from(networthSnapshots)).toEqual([
      {
        userId: (await testScope()).userId,
        date: TODAY,
        totalUsdMinor: 10000,
        banksUsdMinor: 10000,
        cryptoUsdMinor: 0,
      },
    ]);
  });

  it('logs which source the rates came from', async () => {
    const deps = await testDeps({ fetchImpl: valyutaFetch() });
    await startMoneyJobs(deps, recorder().schedule);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/\[jobs\].*rates.*2026-12-08.*valyuta/));
  });

  it('logs cbar when valyuta.com fails and CBAR answers', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes('valyuta.com')) return new Response('nope', { status: 500 });
      return new Response(cbarXml.replace('04.12.2026', '08.12.2026'));
    });
    const deps = await testDeps({ fetchImpl });
    await startMoneyJobs(deps, recorder().schedule);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/\[jobs\].*rates.*cbar/));
    expect(await deps.db.select().from(fxRates)).toHaveLength(6);
  });

  it('skips the fetch when there is already a rate row for today, and still takes the snapshot', async () => {
    const fetchImpl = valyutaFetch();
    const deps = await testDeps({ fetchImpl });
    await deps.db.insert(fxRates).values({ date: TODAY, code: 'USD', aznPerUnit: 1.7 });
    await addAccount(deps.db, { openingBalanceMinor: 3000 });
    await startMoneyJobs(deps, recorder().schedule);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect((await deps.db.select().from(networthSnapshots)).map((r) => r.totalUsdMinor)).toEqual([3000]);
  });

  it('fetches when the stored rates are from an earlier day only', async () => {
    const fetchImpl = valyutaFetch();
    const deps = await testDeps({ fetchImpl });
    await deps.db.insert(fxRates).values({ date: '2026-12-07', code: 'USD', aznPerUnit: 1.7 });
    await startMoneyJobs(deps, recorder().schedule);
    expect(fetchImpl).toHaveBeenCalled();
  });

  it('logs a failing fetch, still resolves, and still takes a snapshot from the rates already stored', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new Error('network down');
    });
    const deps = await testDeps({ fetchImpl });
    await deps.db.insert(fxRates).values({ date: '2026-12-07', code: 'USD', aznPerUnit: 1.7 });
    await addAccount(deps.db, { openingBalanceMinor: 3000 });
    await expect(startMoneyJobs(deps, recorder().schedule)).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith('[jobs] money/rates sync failed:', expect.any(Error));
    expect((await deps.db.select().from(networthSnapshots)).map((r) => r.totalUsdMinor)).toEqual([3000]);
  });

  it('logs a failing snapshot and still resolves', async () => {
    const fetchImpl = valyutaFetch();
    const deps = await testDeps({ fetchImpl });
    // A rate row for today skips the sync, so the EUR account has no rate to be valued with.
    await deps.db.insert(fxRates).values({ date: TODAY, code: 'USD', aznPerUnit: 1.7 });
    await addAccount(deps.db, { currency: 'EUR' });
    await expect(startMoneyJobs(deps, recorder().schedule)).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith(
      expect.stringMatching(/^\[jobs\] money\/snapshot failed for user /),
      expect.any(Error),
    );
    expect(await deps.db.select().from(networthSnapshots)).toEqual([]);
  });

  it('gives a hung upstream 10 seconds at most: every fetch carries an abort signal', async () => {
    const fetchImpl = valyutaFetch();
    const deps = await testDeps({ fetchImpl });
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    await startMoneyJobs(deps, recorder().schedule);
    expect(fetchImpl.mock.calls.length).toBeGreaterThan(0);
    for (const [, init] of fetchImpl.mock.calls) expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(timeout).toHaveBeenCalledWith(10_000);
  });

  it('resolves and logs when the upstream never answers and the timeout fires', async () => {
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => realTimeout(20));
    const fetchImpl = neverResolves();
    const deps = await testDeps({ fetchImpl });
    await expect(startMoneyJobs(deps, recorder().schedule)).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith('[jobs] money/rates sync failed:', expect.any(Error));
    // valyuta.com (6 requests), then CBAR (1 request), each cut off.
    expect(fetchImpl).toHaveBeenCalledTimes(7);
    expect(await deps.db.select().from(fxRates)).toEqual([]);
  });

  it('rejects when registering a schedule throws, so the caller can report it', async () => {
    const deps = await testDeps({ fetchImpl: valyutaFetch() });
    const schedule: Schedule = () => {
      throw new Error('Invalid time zone specified');
    };
    await expect(startMoneyJobs(deps, schedule)).rejects.toThrow('Invalid time zone specified');
  });

  describe('rates retry', () => {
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

    it('is registered even when the startup sync stored rates, and then does nothing', async () => {
      const fetchImpl = valyutaFetch();
      const deps = await testDeps({ fetchImpl });
      const { registered, schedule } = recorder();
      await startMoneyJobs(deps, schedule);
      expect(registered.map(({ expression }) => expression)).toContain('*/5 * * * *');
      fetchImpl.mockClear();
      await expect(registered[1]!.fn()).resolves.toBeUndefined();
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('the retry tick syncs while there is no rate row and does nothing once one exists', async () => {
      const { state, fetchImpl } = flaky();
      const deps = await testDeps({ fetchImpl });
      const { registered, schedule } = recorder();
      await startMoneyJobs(deps, schedule);
      const retry = registered[1]!.fn;
      expect(await deps.db.select().from(fxRates)).toEqual([]);

      errorLog.mockClear();
      await retry();
      expect(errorLog).toHaveBeenCalledWith('[jobs] money/rates retry failed:', expect.any(Error));
      expect(await deps.db.select().from(fxRates)).toEqual([]);

      state.online = true;
      await retry();
      expect(await deps.db.select().from(fxRates)).toHaveLength(6);

      fetchImpl.mockClear();
      await retry();
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('does nothing when older rates are already stored', async () => {
      const { fetchImpl } = flaky();
      const deps = await testDeps({ fetchImpl });
      await deps.db.insert(fxRates).values({ date: '2026-12-07', code: 'USD', aznPerUnit: 1.7 });
      const { registered, schedule } = recorder();
      await startMoneyJobs(deps, schedule);
      fetchImpl.mockClear();
      await registered[1]!.fn();
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('does not fetch again when the daily job already stored the rates', async () => {
      const { state, fetchImpl } = flaky();
      const deps = await testDeps({ fetchImpl });
      const { registered, schedule } = recorder();
      await startMoneyJobs(deps, schedule);
      state.online = true;
      await registered[0]!.fn();
      fetchImpl.mockClear();
      await expect(registered[1]!.fn()).resolves.toBeUndefined();
      expect(fetchImpl).not.toHaveBeenCalled();
    });
  });

  describe('scheduled callbacks', () => {
    it("the rates job fetches today's rates and logs the source", async () => {
      const clock = fixedClock(TODAY);
      const deps = await testDeps({ clock, fetchImpl: valyutaFetch() });
      await deps.db.insert(fxRates).values({ date: TODAY, code: 'USD', aznPerUnit: 1.7 }); // so startup skips the sync
      const fetchImpl = valyutaFetch();
      const { registered, schedule } = recorder();
      await startMoneyJobs({ ...deps, fetchImpl }, schedule);
      expect(fetchImpl).not.toHaveBeenCalled();

      clock.advance(24 * 60 * 60 * 1000); // the job reads the date when it fires
      log.mockClear();
      await registered[0].fn();
      expect(fetchImpl).toHaveBeenCalled();
      expect(fetchImpl.mock.calls[0][0]).toContain('2026-12-09');
      expect(log).toHaveBeenCalledWith(expect.stringMatching(/\[jobs\].*rates.*valyuta/));
    });

    it("the snapshot job waits for each user's own 23:55 and snapshots a day once", async () => {
      const clock = fixedClock(TODAY);
      const deps = await testDeps({ clock, fetchImpl: valyutaFetch() });
      await addAccount(deps.db, { openingBalanceMinor: 4000 });
      const { registered, schedule } = recorder();
      await startMoneyJobs(deps, schedule);
      const snapshotDates = async () => (await deps.db.select().from(networthSnapshots)).map((r) => r.date).sort();

      // 16:00 in Baku on the 9th: nothing is due yet.
      clock.advance(24 * 60 * 60 * 1000);
      await registered[2].fn();
      expect(await snapshotDates()).toEqual([TODAY]);

      // 23:55 in Baku, which is still 14:55 in New York: only the Baku user is due.
      const other = await testScope('ny@test.local', clock);
      await deps.db.insert(userSettings).values({ userId: other.userId, data: { timeZone: 'America/New_York' } });
      await addAccount(deps.db, { userId: other.userId, openingBalanceMinor: 900 });
      clock.advance(7 * 60 * 60 * 1000 + 55 * 60 * 1000);
      await registered[2].fn();
      await registered[2].fn();
      expect(await snapshotDates()).toEqual([TODAY, '2026-12-09']);
      expect((await deps.db.select().from(networthSnapshots)).some((r) => r.userId === other.userId)).toBe(false);

      // 23:55 in New York.
      clock.advance(9 * 60 * 60 * 1000);
      await registered[2].fn();
      const ny = (await deps.db.select().from(networthSnapshots)).filter((r) => r.userId === other.userId);
      expect(ny.map((r) => [r.date, r.totalUsdMinor])).toEqual([['2026-12-09', 900]]);
    });

    it('the rates job logs a failure and resolves', async () => {
      const fetchImpl = vi.fn<typeof fetch>(async () => {
        throw new Error('network down');
      });
      const deps = await testDeps({ fetchImpl });
      const { registered, schedule } = recorder();
      await startMoneyJobs(deps, schedule);
      errorLog.mockClear();
      await expect(registered[0].fn()).resolves.toBeUndefined();
      expect(errorLog).toHaveBeenCalledWith('[jobs] money/rates sync failed:', expect.any(Error));
    });

    it('the snapshot job logs a failure and resolves', async () => {
      const clock = fixedClock(TODAY);
      const deps = await testDeps({ clock, fetchImpl: valyutaFetch() });
      const { registered, schedule } = recorder();
      await startMoneyJobs(deps, schedule);
      await addAccount(deps.db, { currency: 'EUR', openingBalanceMinor: 100 });
      await deps.db.delete(fxRates).where(eq(fxRates.code, 'EUR'));
      clock.advance(7 * 60 * 60 * 1000 + 55 * 60 * 1000); // 23:55 in Baku
      errorLog.mockClear();
      await expect(registered[2].fn()).resolves.toBeUndefined();
      expect(errorLog).toHaveBeenCalledWith(
        expect.stringMatching(/^\[jobs\] money\/snapshot failed for user /),
        expect.any(Error),
      );
    });
  });
});
