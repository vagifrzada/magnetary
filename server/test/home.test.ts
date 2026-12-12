import {
  TILE_IDS,
  type CryptoTile,
  type GreetingTile,
  type HomeView,
  type NetWorthTile,
  type NoteTile,
  type TodayTile,
} from '@board/shared';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { fixedClock } from '../src/clock';
import { accounts, categories, fxRates, networthSnapshots, walletTransfers } from '../src/db/schema';
import { loggedInAgent, resetDb, TEST_TODAY, testDeps, testModules } from './helpers';
import { addTemplate, forgetStoredDays, MORNING } from './checklist-helpers';
import { seedWallet } from './wallet-fixtures';

async function setup(today = TEST_TODAY) {
  const deps = await testDeps({ clock: fixedClock(today) });
  const app = createApp(deps, testModules());
  return { deps, app, agent: await loggedInAgent(app) };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

async function createAccount(ctx: Ctx, body: Record<string, unknown> = {}): Promise<string> {
  const res = await ctx.agent
    .post('/api/money/accounts')
    .send({ name: 'Kapital AZN', type: 'bank', currency: 'AZN', openingBalance: '1500.00', ...body });
  expect(res.status).toBe(201);
  return res.body.id;
}

async function addRates(
  ctx: Ctx,
  rows: { date: string; aznPerUnit: number }[] = [{ date: '2026-12-01', aznPerUnit: 1.7 }],
) {
  await ctx.deps.db.insert(fxRates).values(rows.map((row) => ({ ...row, code: 'USD' })));
}

async function snapshot(ctx: Ctx, date: string, totalUsdMinor: number) {
  await ctx.deps.db
    .insert(networthSnapshots)
    .values({ date, totalUsdMinor, banksUsdMinor: totalUsdMinor, cryptoUsdMinor: 0 });
}

async function createCategory(ctx: Ctx, name: string, kind: 'expense' | 'income'): Promise<string> {
  const [row] = await ctx.deps.db.insert(categories).values({ name, kind }).returning();
  return row!.id;
}

async function home(ctx: Ctx, currency = 'USD'): Promise<HomeView> {
  const res = await ctx.agent.get(`/api/home?currency=${currency}`);
  expect(res.status).toBe(200);
  return res.body;
}

async function netWorthTile(ctx: Ctx, currency = 'USD'): Promise<NetWorthTile> {
  const result = (await home(ctx, currency)).tiles['money-net-worth'];
  expect(result?.ok).toBe(true);
  return (result as { ok: true; data: NetWorthTile }).data;
}

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
});

describe('GET /api/home', () => {
  it('answers each registered tile for the currency, with today from the clock', async () => {
    const ctx = await setup('2027-02-03');
    const view = await home(ctx, 'AZN');
    expect([view.today, view.currency]).toEqual(['2027-02-03', 'AZN']);
    expect(Object.keys(view.tiles).sort()).toEqual([...TILE_IDS].sort());
    // An empty install needs no rate, in either currency.
    expect(Object.values(view.tiles).map((tile) => tile.ok)).toEqual(Object.values(view.tiles).map(() => true));
    expect(view.tiles['money-net-worth']).toEqual({
      ok: true,
      data: {
        totalMinor: 0,
        banksMinor: 0,
        cryptoMinor: 0,
        changeMonthMinor: null,
        changeMonthPct: null,
        line: [{ date: '2027-02-03', totalMinor: 0 }],
      },
    });
    expect(view.tiles['crypto-wallets']).toEqual({ ok: true, data: { totalMinor: 0, wallets: [] } });
    expect(view.tiles['checklist-greeting']).toEqual({ ok: true, data: { date: '2027-02-03', open: 0, total: 0 } });
    expect(view.tiles['checklist-today']).toEqual({ ok: true, data: { date: '2027-02-03', items: [] } });
    expect(view.tiles['checklist-note']).toEqual({ ok: true, data: { date: '2027-02-03', excerpt: '', more: false } });
  });

  it('gives the net worth total, banks, crypto, the change since the last snapshot of last month and a 30-day line ending at today’s live total', async () => {
    const ctx = await setup();
    await addRates(ctx);
    await createAccount(ctx, { openingBalance: '340.00' });
    await seedWallet(ctx.deps.db, { tokens: [{ token: 'usdc', symbol: 'USDC', valueUsdMinor: 15000 }] });
    await snapshot(ctx, '2026-11-08', 1000); // 31 days back: outside the line
    await snapshot(ctx, '2026-11-09', 2000); // 30 days ending today, inclusive
    await snapshot(ctx, '2026-11-30', 10000);
    await snapshot(ctx, '2026-12-05', 12000);
    await snapshot(ctx, '2026-12-08', 99999); // today's stored row gives way to the live total

    expect(await netWorthTile(ctx, 'USD')).toEqual({
      totalMinor: 35000,
      banksMinor: 20000,
      cryptoMinor: 15000,
      changeMonthMinor: 25000,
      changeMonthPct: 2.5,
      line: [
        { date: '2026-11-09', totalMinor: 2000 },
        { date: '2026-11-30', totalMinor: 10000 },
        { date: '2026-12-05', totalMinor: 12000 },
        { date: '2026-12-08', totalMinor: 35000 },
      ],
    });
    // Each snapshot is valued at the rate of its own date, the live total at today's.
    expect(await netWorthTile(ctx, 'AZN')).toEqual({
      totalMinor: 59500,
      banksMinor: 34000,
      cryptoMinor: 25500,
      changeMonthMinor: 42500,
      changeMonthPct: 2.5,
      line: [
        { date: '2026-11-09', totalMinor: 3400 },
        { date: '2026-11-30', totalMinor: 17000 },
        { date: '2026-12-05', totalMinor: 20400 },
        { date: '2026-12-08', totalMinor: 59500 },
      ],
    });
  });

  it('gives the change as null without a snapshot last month, and its percentage as null when that snapshot was 0', async () => {
    const ctx = await setup();
    await createAccount(ctx, { openingBalance: '100.00' });
    await addRates(ctx);
    // Only snapshots outside the previous month: no change.
    await snapshot(ctx, '2026-10-31', 1000);
    await snapshot(ctx, '2026-12-01', 1000);
    expect(await netWorthTile(ctx)).toMatchObject({ changeMonthMinor: null, changeMonthPct: null });

    await snapshot(ctx, '2026-11-30', 0);
    expect(await netWorthTile(ctx)).toMatchObject({ totalMinor: 5882, changeMonthMinor: 5882, changeMonthPct: null });
  });

  it('values only active wallets on the crypto tile, with each ROI %', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const gain = await seedWallet(ctx.deps.db, {
      label: 'Main',
      tokens: [{ token: 'usdc', symbol: 'USDC', valueUsdMinor: 12000 }],
    });
    await ctx.deps.db.insert(walletTransfers).values({
      walletId: gain,
      chain: 'solana',
      txId: 'in',
      seq: '0',
      token: 'usdc',
      symbol: 'USDC',
      decimals: 6,
      direction: 'in',
      amountRaw: '1000000',
      at: new Date('2026-12-02T10:00:00Z'),
      usdMinor: 10000,
      priceStatus: 'priced',
    });
    await seedWallet(ctx.deps.db, {
      label: 'Empty',
      family: 'evm',
      address: '0x0000000000000000000000000000000000000002',
      tokens: [{ token: 'native', symbol: 'ETH', valueUsdMinor: 3000 }],
    });
    // An old wallet's value and ROI are left out.
    await seedWallet(ctx.deps.db, {
      label: 'Old',
      family: 'evm',
      address: '0x0000000000000000000000000000000000000001',
      archived: true,
      tokens: [{ token: 'native', symbol: 'ETH', valueUsdMinor: 99999 }],
    });

    const tile = (await home(ctx, 'AZN')).tiles['crypto-wallets'] as { ok: true; data: CryptoTile };
    expect(tile.data).toEqual({
      totalMinor: 25500,
      wallets: [
        { id: expect.any(String), label: 'Empty', roiPct: null },
        { id: gain, label: 'Main', roiPct: 0.2 },
      ],
    });
  });

  it('answers 400 for an unknown currency and 401 without a session', async () => {
    const ctx = await setup();
    expect((await request(ctx.app).get('/api/home?currency=USD')).status).toBe(401);
    for (const query of ['', '?currency=EUR', '?currency=usd', '?currency=']) {
      const res = await ctx.agent.get(`/api/home${query}`);
      expect([query, res.status, res.body.error]).toEqual([query, 400, 'validation']);
    }
  });

  it('no longer answers /api/board', async () => {
    const ctx = await setup();
    const res = await ctx.agent.get('/api/board?currency=USD');
    expect([res.status, res.body]).toEqual([404, { error: 'not_found' }]);
  });
});

describe('the checklist tiles', () => {
  it('count, list and excerpt today, with a carried to-do open on the list and in the count', async () => {
    const ctx = await setup();
    const add = async (date: string, text: string): Promise<string> => {
      const res = await ctx.agent.post(`/api/checklist/days/${date}/items`).send({ text });
      expect(res.status).toBe(201);
      return res.body.id;
    };
    const carried = await add('2026-12-05', 'Renew domain');
    const gym = await add('2026-12-08', 'Gym');
    await add('2026-12-08', 'Call Elvin');
    // Not today's: another day's own item and note stay off the tiles.
    await add('2026-12-09', 'Tomorrow');
    await ctx.agent.put('/api/checklist/days/2026-12-07/note').send({ body: 'Yesterday only' });
    expect((await ctx.agent.patch(`/api/checklist/day-items/${gym}`).send({ done: true })).status).toBe(200);
    const note = 'Çay, şəkər\n\nrent\nbread\nmilk';
    expect((await ctx.agent.put('/api/checklist/days/2026-12-08/note').send({ body: note })).status).toBe(204);

    const { tiles } = await home(ctx);

    expect(tiles['checklist-greeting']).toEqual({ ok: true, data: { date: '2026-12-08', open: 2, total: 3 } });
    const today = (tiles['checklist-today'] as { ok: true; data: TodayTile }).data;
    expect(today.date).toBe('2026-12-08');
    expect(today.items.map(({ id, text, done, carriedFrom }) => ({ id, text, done, carriedFrom }))).toEqual([
      { id: carried, text: 'Renew domain', done: false, carriedFrom: '2026-12-05' },
      { id: gym, text: 'Gym', done: true, carriedFrom: null },
      { id: expect.any(String), text: 'Call Elvin', done: false, carriedFrom: null },
    ]);
    expect(tiles['checklist-note']).toEqual({
      ok: true,
      data: { date: '2026-12-08', excerpt: 'Çay, şəkər\nrent\nbread', more: true },
    });
  });

  it('shows a switched-on template’s items on the Today tile and counts them in the greeting without Checklist being opened', async () => {
    const ctx = await setup();
    await addTemplate(ctx.agent, MORNING);
    await forgetStoredDays(ctx.deps.db);

    const { tiles } = await home(ctx);

    expect((tiles['checklist-greeting'] as { ok: true; data: GreetingTile }).data).toEqual({
      date: TEST_TODAY,
      open: 2,
      total: 2,
    });
    const today = (tiles['checklist-today'] as { ok: true; data: TodayTile }).data;
    expect(today.items.map((i) => i.text)).toEqual(['Stretch', 'Water the plants']);
    expect(today.items.map((i) => [i.templateItemId === null, i.preview])).toEqual([
      [false, false],
      [false, false],
    ]);
    expect((tiles['checklist-note'] as { ok: true; data: NoteTile }).data.excerpt).toBe('');
  });

  it('gives today’s note on its tile as plain text', async () => {
    const ctx = await setup();
    const note = '**Buy** milk\n- Call [Elvin](https://x.az)';
    expect((await ctx.agent.put(`/api/checklist/days/${TEST_TODAY}/note`).send({ body: note })).status).toBe(204);

    const { tiles } = await home(ctx);

    expect(tiles['checklist-note']).toEqual({
      ok: true,
      data: { date: TEST_TODAY, excerpt: 'Buy milk\nCall Elvin', more: false },
    });
  });
});

describe('the net worth tile', () => {
  it('sums non-archived bank and cash accounts at today’s rate and leaves crypto at 0', async () => {
    const ctx = await setup();
    await addRates(ctx);
    await createAccount(ctx, { openingBalance: '170.00' });
    await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '30.00' });
    await createAccount(ctx, { name: 'Cash', type: 'cash', openingBalance: '17.00' });
    const old = await createAccount(ctx, { name: 'Old', openingBalance: '900.00' });
    await ctx.deps.db.update(accounts).set({ archived: true }).where(eq(accounts.id, old));
    expect(await netWorthTile(ctx, 'USD')).toMatchObject({ totalMinor: 14000, banksMinor: 14000, cryptoMinor: 0 });
    expect(await netWorthTile(ctx, 'AZN')).toMatchObject({ totalMinor: 23800, banksMinor: 23800, cryptoMinor: 0 });
  });

  it('adds the active wallets’ visible tokens as crypto, in the display currency, and leaves the banks alone', async () => {
    const ctx = await setup();
    await addRates(ctx);
    await createAccount(ctx, { openingBalance: '170.00' });
    await seedWallet(ctx.deps.db, {
      tokens: [
        { token: 'usdc', symbol: 'USDC', valueUsdMinor: 10000 },
        { token: 'spam', symbol: 'SPAM', valueUsdMinor: null },
      ],
    });
    await seedWallet(ctx.deps.db, {
      label: 'Old',
      family: 'evm',
      address: '0x0000000000000000000000000000000000000001',
      archived: true,
      tokens: [{ token: 'native', symbol: 'ETH', valueUsdMinor: 99999 }],
    });
    expect(await netWorthTile(ctx, 'AZN')).toMatchObject({ totalMinor: 34000, banksMinor: 17000, cryptoMinor: 17000 });
    expect(await netWorthTile(ctx, 'USD')).toMatchObject({ totalMinor: 20000, banksMinor: 10000, cryptoMinor: 10000 });
  });

  it('does not count a wallet as a bank account: income recorded against it changes nothing', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const walletId = await seedWallet(ctx.deps.db, {
      tokens: [{ token: 'usdc', symbol: 'USDC', valueUsdMinor: 10000 }],
    });
    const before = await netWorthTile(ctx, 'AZN');
    expect(before).toMatchObject({ totalMinor: 17000, banksMinor: 0, cryptoMinor: 17000 });
    const airdrops = await createCategory(ctx, 'Airdrops', 'income');
    const res = await ctx.agent
      .post('/api/money/transactions')
      .send({ accountId: walletId, kind: 'income', amount: '500.00', categoryId: airdrops, date: '2026-12-02' });
    expect(res.status).toBe(201);
    expect(await netWorthTile(ctx, 'AZN')).toEqual(before);
  });

  it('reflects an expense in the account balance', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx, { openingBalance: '100.00' });
    const categoryId = await createCategory(ctx, 'Food', 'expense');
    const res = await ctx.agent
      .post('/api/money/transactions')
      .send({ accountId: account, kind: 'expense', amount: '30.00', categoryId, date: '2026-12-02' });
    expect(res.status).toBe(201);
    expect((await netWorthTile(ctx, 'AZN')).totalMinor).toBe(7000);
  });

  it('shows an AZN account in AZN without any stored rate, and fails only this tile for a USD one', async () => {
    const ctx = await setup();
    await createAccount(ctx, { openingBalance: '10.00' });
    expect((await netWorthTile(ctx, 'AZN')).totalMinor).toBe(1000);

    await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '10.00' });
    const view = await home(ctx, 'AZN');
    expect(view.tiles['money-net-worth']).toEqual({ ok: false, error: 'rates_missing' });
    expect(view.tiles['crypto-wallets']).toEqual({ ok: true, data: { totalMinor: 0, wallets: [] } });
  });

  describe('the change this month', () => {
    it('uses the latest snapshot of the previous month when the last day was missed, and the later of two', async () => {
      const ctx = await setup();
      await addRates(ctx);
      await createAccount(ctx, { openingBalance: '340.00' });
      await snapshot(ctx, '2026-11-28', 15000);
      expect((await netWorthTile(ctx)).changeMonthMinor).toBe(5000);
      await snapshot(ctx, '2026-11-30', 18000);
      expect((await netWorthTile(ctx)).changeMonthMinor).toBe(2000);
    });

    it('never uses a snapshot of the current month or of an earlier month', async () => {
      const ctx = await setup();
      await addRates(ctx);
      await createAccount(ctx, { openingBalance: '340.00' });
      await snapshot(ctx, '2026-10-31', 15000);
      await snapshot(ctx, '2026-12-01', 19000);
      expect((await netWorthTile(ctx)).changeMonthMinor).toBeNull();
      await snapshot(ctx, '2026-11-20', 15000);
      expect((await netWorthTile(ctx)).changeMonthMinor).toBe(5000);
    });

    it('is the current total minus the 2026-11-30 snapshot, and can be negative', async () => {
      const ctx = await setup();
      await addRates(ctx);
      await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '120.00' });
      await snapshot(ctx, '2026-11-30', 10000);
      expect(await netWorthTile(ctx)).toMatchObject({ totalMinor: 12000, changeMonthMinor: 2000 });
      await ctx.deps.db.update(networthSnapshots).set({ totalUsdMinor: 25000 });
      expect((await netWorthTile(ctx)).changeMonthMinor).toBe(-13000);
    });

    it('converts the snapshot at its own date when the display currency is AZN', async () => {
      const ctx = await setup();
      await addRates(ctx, [
        { date: '2026-11-28', aznPerUnit: 1.6 },
        { date: '2026-11-30', aznPerUnit: 1.65 },
        { date: '2026-12-01', aznPerUnit: 1.7 },
      ]);
      await createAccount(ctx, { openingBalance: '340.00' });
      await snapshot(ctx, '2026-11-28', 10000);
      // 10000 USD cents at 1.6 is 16000 qəpik, not 17000.
      expect((await netWorthTile(ctx, 'AZN')).changeMonthMinor).toBe(34000 - 16000);
    });

    it('looks at the last day of the previous year in January', async () => {
      const ctx = await setup('2027-01-10');
      await createAccount(ctx, { openingBalance: '100.00' });
      await snapshot(ctx, '2026-12-31', 4000);
      await addRates(ctx);
      expect((await netWorthTile(ctx, 'AZN')).changeMonthMinor).toBe(10000 - 6800);
    });
  });
});
