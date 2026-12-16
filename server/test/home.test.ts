import {
  EXPENSES_TILES,
  GOALS_TILES,
  TILE_IDS,
  type BillsTile,
  type CryptoTile,
  type GoalsWeekTile,
  type GreetingTile,
  type HomeView,
  type MonthView,
  type NetWorthTile,
  type NoteTile,
  type PaceTile,
  type SpentTile,
  type TileResult,
  type TodayTile,
} from '@magnetary/shared';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { userByEmail } from '../src/auth/users';
import { fixedClock } from '../src/clock';
import { accounts, categories, fxRates, networthSnapshots, transactions, walletTransfers } from '../src/db/schema';
import {
  loggedInAgent,
  resetDb,
  seedDefaults,
  TEST_EMAIL,
  TEST_TODAY,
  testDeps,
  testModules,
  testScope,
  testUser,
} from './helpers';
import { addTemplate, forgetStoredDays, MORNING } from './checklist-helpers';
import { addBill, billBody, seedTestBills } from './expenses-helpers';
import { seedWallet } from './wallet-fixtures';

/** The owner starts with no categories, so each test sets up only what it counts; `seedDefaults` adds them. */
async function setup(today = TEST_TODAY) {
  const deps = await testDeps({ clock: fixedClock(today) });
  const app = createApp(deps, testModules());
  if (!(await userByEmail(deps.db, TEST_EMAIL))) await testUser(deps.db, { seed: false, clock: deps.clock });
  const agent = await loggedInAgent(app);
  return { deps, app, agent, scope: await testScope(TEST_EMAIL, deps.clock) };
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
    .values({ userId: ctx.scope.userId, date, totalUsdMinor, banksUsdMinor: totalUsdMinor, cryptoUsdMinor: 0 });
}

type CategoryValues = {
  limitMinor?: number;
  limitCurrency?: 'USD' | 'AZN';
  position?: number;
  archived?: boolean;
};

async function createCategory(
  ctx: Ctx,
  name: string,
  kind: 'expense' | 'income',
  values: CategoryValues = {},
): Promise<string> {
  const [row] = await ctx.deps.db
    .insert(categories)
    .values({
      userId: ctx.scope.userId,
      name,
      kind,
      limitMinor: values.limitMinor ?? null,
      limitCurrency: values.limitCurrency ?? null,
      position: values.position ?? 0,
      archived: values.archived ?? false,
    })
    .returning();
  return row!.id;
}

async function spend(ctx: Ctx, accountId: string, categoryId: string, amount: string, date: string, kind = 'expense') {
  const res = await ctx.agent.post('/api/money/transactions').send({ accountId, kind, amount, categoryId, date });
  expect(res.status).toBe(201);
  return res.body;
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

async function tileResult<T>(ctx: Ctx, id: string, currency = 'USD'): Promise<TileResult<T>> {
  return (await home(ctx, currency)).tiles[id] as TileResult<T>;
}

/** The tile's data; fails the test when the tile answered with an error. */
async function tileData<T>(ctx: Ctx, id: string, currency = 'USD'): Promise<T> {
  const result = await tileResult<T>(ctx, id, currency);
  expect(result).toMatchObject({ ok: true });
  return (result as { ok: true; data: T }).data;
}

const billsTile = (ctx: Ctx, currency = 'USD') => tileData<BillsTile>(ctx, EXPENSES_TILES.bills, currency);
const spentTile = (ctx: Ctx, currency = 'USD') => tileData<SpentTile>(ctx, EXPENSES_TILES.spent, currency);
const paceTile = (ctx: Ctx, currency = 'USD') => tileData<PaceTile>(ctx, EXPENSES_TILES.pace, currency);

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
    expect(view.tiles['expenses-bills']).toEqual({
      ok: true,
      data: { month: '2027-02', paid: 0, total: 0, hasBills: false, dueMinor: 0, next: null },
    });
    expect(view.tiles['expenses-spent']).toEqual({
      ok: true,
      data: { month: '2027-02', totalMinor: 0, comparedTo: '2027-01-03', lastMonthToDateMinor: 0, limits: [] },
    });
    expect(view.tiles['expenses-pace']).toEqual({
      ok: true,
      data: {
        month: '2027-02',
        spentMinor: 0,
        projectedMinor: 0,
        thisMonth: [0, 0, 0],
        lastMonth: Array.from({ length: 31 }, () => 0),
      },
    });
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
      userId: ctx.scope.userId,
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

describe('the crypto tile', () => {
  it('agrees with the crypto value on the net worth tile: the summed USD is converted once', async () => {
    const ctx = await setup();
    await addRates(ctx);
    // 1 USD cent is 1.7 qəpik, which rounds to 2; two wallets of it are 4 converted one by one but 3 together.
    for (const [label, address] of [
      ['One', '0x0000000000000000000000000000000000000001'],
      ['Two', '0x0000000000000000000000000000000000000002'],
    ] as const) {
      await seedWallet(ctx.deps.db, {
        label,
        family: 'evm',
        address,
        tokens: [{ token: 'native', symbol: 'ETH', valueUsdMinor: 1 }],
      });
    }

    const crypto = await tileData<CryptoTile>(ctx, 'crypto-wallets', 'AZN');
    expect(crypto.totalMinor).toBe(3);
    expect((await netWorthTile(ctx, 'AZN')).cryptoMinor).toBe(crypto.totalMinor);
  });
});

describe('the bills tile', () => {
  async function setupBills(today = TEST_TODAY) {
    const ctx = await setup(today);
    const subscriptions = await createCategory(ctx, 'Subscriptions', 'expense');
    const account = await createAccount(ctx);
    const add = (name: string, overrides: Parameters<typeof billBody>[1] = {}) =>
      addBill(ctx.agent, billBody(subscriptions, { name, amount: '25.00', currency: 'AZN', ...overrides }));
    const pay = async (billId: string, month = '2026-12') => {
      const res = await ctx.agent
        .post(`/api/expenses/months/${month}/bills/${billId}/pay`)
        .send({ accountId: account });
      expect(res.status).toBe(201);
    };
    return { ctx, add, pay, subscriptions };
  }

  it('counts one paid, takes the overdue one as next ahead of one due later, and adds up what is still due', async () => {
    const { ctx, add, pay } = await setupBills();
    await pay((await add('Rent', { amount: '40.00', schedule: { kind: 'monthly', day: 2 } })).id);
    await add('Spotify', { amount: '7.50', schedule: { kind: 'monthly', day: 3 } });
    await add('Internet', { amount: '25.00', schedule: { kind: 'monthly', day: 15 } });

    expect(await billsTile(ctx, 'AZN')).toEqual({
      month: '2026-12',
      paid: 1,
      total: 3,
      hasBills: true,
      dueMinor: 3250,
      next: { name: 'Spotify', dueDate: '2026-12-03', overdue: true },
    });
  });

  it('takes the earliest bill still ahead as next when none is overdue, and does not mark it overdue', async () => {
    const { ctx, add } = await setupBills();
    await add('Internet', { schedule: { kind: 'monthly', day: 20 } });
    await add('Gym', { schedule: { kind: 'monthly', day: 15 } });

    expect((await billsTile(ctx, 'AZN')).next).toEqual({ name: 'Gym', dueDate: '2026-12-15', overdue: false });
  });

  it('answers zeros and no next with no bills, and needs no rate', async () => {
    const ctx = await setup();

    expect(await billsTile(ctx, 'AZN')).toEqual({
      month: '2026-12',
      paid: 0,
      total: 0,
      hasBills: false,
      dueMinor: 0,
      next: null,
    });
  });

  it('takes next from January when every bill of December is paid, and leaves January out of the counts', async () => {
    const { ctx, add, pay } = await setupBills('2026-12-28');
    await pay((await add('Claude', { schedule: { kind: 'monthly', day: 1 } })).id);

    expect(await billsTile(ctx, 'AZN')).toEqual({
      month: '2026-12',
      paid: 1,
      total: 1,
      hasBills: true,
      dueMinor: 0,
      next: { name: 'Claude', dueDate: '2027-01-01', overdue: false },
    });
  });

  it('keeps an unpaid bill of December as next, overdue, ahead of the one for January', async () => {
    const { ctx, add } = await setupBills('2026-12-28');
    await add('Claude', { schedule: { kind: 'monthly', day: 1 } });

    expect(await billsTile(ctx, 'AZN')).toMatchObject({
      paid: 0,
      total: 1,
      dueMinor: 2500,
      next: { name: 'Claude', dueDate: '2026-12-01', overdue: true },
    });
  });

  it('shows a yearly bill due in January as next without counting it in December or in what is due', async () => {
    const { ctx, add } = await setupBills('2026-12-28');
    await add('Spotify', { schedule: { kind: 'yearly', month: 1, day: 2 } });

    expect(await billsTile(ctx, 'AZN')).toEqual({
      month: '2026-12',
      paid: 0,
      total: 0,
      hasBills: true,
      dueMinor: 0,
      next: { name: 'Spotify', dueDate: '2027-01-02', overdue: false },
    });
  });

  it('leaves out a yearly bill due in March when it is December', async () => {
    const { ctx, add } = await setupBills('2026-12-28');
    await add('Domain', { schedule: { kind: 'yearly', month: 3, day: 10 } });

    expect((await billsTile(ctx, 'AZN')).next).toBeNull();
  });

  it('rolls over from December into the next year and from January into a shorter February', async () => {
    const dec = await setupBills('2026-12-31');
    await dec.pay((await dec.add('Claude', { schedule: { kind: 'monthly', day: 15 } })).id);
    expect((await billsTile(dec.ctx, 'AZN')).next).toEqual({ name: 'Claude', dueDate: '2027-01-15', overdue: false });

    await resetDb(dec.ctx.deps.db);
    const jan = await setupBills('2027-01-31');
    await jan.pay((await jan.add('Claude', { schedule: { kind: 'monthly', day: 1 } })).id, '2027-01');
    expect((await billsTile(jan.ctx, 'AZN')).next).toEqual({ name: 'Claude', dueDate: '2027-02-01', overdue: false });
  });

  it('values what is still due in the display currency at today’s rate, and only for this month', async () => {
    const { ctx, add } = await setupBills();
    await addRates(ctx, [
      { date: '2026-12-01', aznPerUnit: 1.7 },
      { date: '2026-12-08', aznPerUnit: 2 },
    ]);
    await add('Claude', { amount: '10.00', currency: 'USD', schedule: { kind: 'monthly', day: 1 } });
    await add('Internet', { amount: '25.00', schedule: { kind: 'monthly', day: 20 } });
    await add('Domain', { amount: '99.00', schedule: { kind: 'yearly', month: 1, day: 9 } });

    expect((await billsTile(ctx, 'AZN')).dueMinor).toBe(2000 + 2500);
    expect((await billsTile(ctx, 'USD')).dueMinor).toBe(1000 + 1250);
  });

  const oneOff = (ctx: Ctx, categoryId: string, month: string, dueDate: string, amount = '60.00') =>
    ctx.agent
      .post(`/api/expenses/months/${month}/bills`)
      .send({ name: 'Plumber', amount, currency: 'AZN', categoryId, dueDate });

  it('counts a one-off bill of this month: in the total, in what is due and as next', async () => {
    const { ctx, add, subscriptions } = await setupBills();
    await add('Internet', { amount: '25.00', schedule: { kind: 'monthly', day: 20 } });
    expect((await oneOff(ctx, subscriptions, '2026-12', '2026-12-10')).status).toBe(201);

    expect(await billsTile(ctx, 'AZN')).toEqual({
      month: '2026-12',
      paid: 0,
      total: 2,
      hasBills: true,
      dueMinor: 8500,
      next: { name: 'Plumber', dueDate: '2026-12-10', overdue: false },
    });
  });

  it('counts a paid one-off in paid, and takes next from a one-off of next month', async () => {
    const { ctx, subscriptions } = await setupBills();
    const account = await createAccount(ctx);
    const plumber = await oneOff(ctx, subscriptions, '2026-12', '2026-12-05');
    await ctx.agent.post(`/api/expenses/month-bills/${plumber.body.id}/pay`).send({ accountId: account }).expect(201);
    await oneOff(ctx, subscriptions, '2027-01', '2027-01-09').expect(201);

    expect(await billsTile(ctx, 'AZN')).toEqual({
      month: '2026-12',
      paid: 1,
      total: 1,
      hasBills: true,
      dueMinor: 0,
      next: { name: 'Plumber', dueDate: '2027-01-09', overdue: false },
    });
  });

  it('knows a bill exists when only a one-off does, and not when the only bill is archived', async () => {
    const { ctx, add, subscriptions } = await setupBills();
    const claude = await add('Claude', { schedule: { kind: 'yearly', month: 6, day: 1 } });
    expect((await billsTile(ctx, 'AZN')).hasBills).toBe(true);
    await ctx.agent.patch(`/api/expenses/bills/${claude.id}`).send({ archived: true }).expect(200);
    expect(await billsTile(ctx, 'AZN')).toMatchObject({ total: 0, hasBills: false, next: null });
    await oneOff(ctx, subscriptions, '2026-12', '2026-12-10').expect(201);
    expect(await billsTile(ctx, 'AZN')).toMatchObject({ total: 1, hasBills: true });
  });

  it('still knows a bill exists when the only bill was archived after its row was stored', async () => {
    const { ctx, add } = await setupBills();
    const rent = await add('Rent', { schedule: { kind: 'monthly', day: 10 } });
    expect(await billsTile(ctx, 'AZN')).toMatchObject({ total: 1, hasBills: true });
    await ctx.agent.patch(`/api/expenses/bills/${rent.id}`).send({ archived: true }).expect(200);
    expect(await billsTile(ctx, 'AZN')).toMatchObject({ total: 1, hasBills: true });
  });

  it('leaves a bill dropped from this month out of the counts, what is due and next', async () => {
    const { ctx, add } = await setupBills();
    await add('Rent', { amount: '40.00', schedule: { kind: 'monthly', day: 2 } });
    await add('Internet', { amount: '25.00', schedule: { kind: 'monthly', day: 20 } });
    const december = (await ctx.agent.get('/api/expenses/months/2026-12')).body as MonthView;
    const rent = december.bills.find((bill) => bill.name === 'Rent')!;
    await ctx.agent.delete(`/api/expenses/month-bills/${rent.id}`).expect(204);

    expect(await billsTile(ctx, 'AZN')).toEqual({
      month: '2026-12',
      paid: 0,
      total: 1,
      hasBills: true,
      dueMinor: 2500,
      next: { name: 'Internet', dueDate: '2026-12-20', overdue: false },
    });
  });

  it('counts bills as unpaid until they are paid', async () => {
    const ctx = await setup();
    await addRates(ctx);
    await seedDefaults(ctx.scope);
    await seedTestBills(ctx.scope);

    expect(await billsTile(ctx)).toEqual({
      month: '2026-12',
      paid: 0,
      total: 2,
      hasBills: true,
      dueMinor: 10750,
      next: { name: 'Claude', dueDate: '2026-12-01', overdue: true },
    });
  });

  it('answers rates_missing for this tile only, when an unpaid bill in another currency needs a rate', async () => {
    const { ctx, add } = await setupBills();
    await add('Claude', { amount: '10.00', currency: 'USD' });

    expect(await tileResult(ctx, EXPENSES_TILES.bills, 'AZN')).toEqual({ ok: false, error: 'rates_missing' });
    expect(await tileResult(ctx, 'crypto-wallets', 'AZN')).toMatchObject({ ok: true });
    // In the bill's own currency nothing is converted.
    expect((await billsTile(ctx, 'USD')).dueMinor).toBe(1000);
  });
});

describe('the spent tile', () => {
  async function setupSpent(today = TEST_TODAY) {
    const ctx = await setup(today);
    const account = await createAccount(ctx);
    const food = await createCategory(ctx, 'Food', 'expense', { limitMinor: 100000, limitCurrency: 'AZN' });
    return { ctx, account, food };
  }

  it('shows the month of the clock, compares with the same day last month and clamps it to a shorter month', async () => {
    const { ctx } = await setupSpent('2027-02-03');
    expect(await spentTile(ctx)).toMatchObject({ month: '2027-02', comparedTo: '2027-01-03' });

    const end = await setup('2026-12-31');
    expect(await spentTile(end)).toMatchObject({ month: '2026-12', comparedTo: '2026-11-30' });
  });

  it('counts December from the 1st through today, both included, and nothing from November, later in December or January', async () => {
    const { ctx, account, food } = await setupSpent();
    await spend(ctx, account, food, '10.00', '2026-11-30');
    await spend(ctx, account, food, '20.00', '2026-12-01');
    await spend(ctx, account, food, '40.00', '2026-12-08');
    await spend(ctx, account, food, '80.00', '2026-12-09');
    await spend(ctx, account, food, '160.00', '2026-12-31');
    await spend(ctx, account, food, '320.00', '2027-01-01');

    const tile = await spentTile(ctx, 'AZN');
    expect(tile.totalMinor).toBe(6000);
    // Like the total, a limit's spent counts through today; what is dated later only lowers what is left.
    expect(tile.limits[0]!.spentMinor).toBe(6000);
    expect(tile.limits[0]!.spentMinor).toBe(tile.totalMinor);
    expect(tile.limits[0]).toMatchObject({ remainingMinor: 100000 - 6000 - 24000, state: 'ok' });
  });

  it('keeps a limit under when only a future-dated expense would push it over, as Analytics does', async () => {
    const { ctx, account, food } = await setupSpent();
    await spend(ctx, account, food, '40.00', '2026-12-08');
    await spend(ctx, account, food, '990.00', '2026-12-20');

    const tile = await spentTile(ctx, 'AZN');
    expect(tile.limits[0]).toMatchObject({ spentMinor: 4000, remainingMinor: -3000, ratio: 0.04, state: 'ok' });

    const analytics = await ctx.agent.get('/api/expenses/analytics?month=2026-12&currency=AZN');
    expect(analytics.body.categories).toEqual([{ categoryId: food, name: 'Food', spentMinor: 4000, over: false }]);
  });

  it('converts a future-dated expense into the limit currency at its own date when lowering what is left', async () => {
    const ctx = await setup();
    await addRates(ctx, [
      { date: '2026-12-01', aznPerUnit: 1.7 },
      { date: '2026-12-15', aznPerUnit: 1.8 },
    ]);
    const usd = await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '500.00' });
    const food = await createCategory(ctx, 'Food', 'expense', { limitMinor: 100000, limitCurrency: 'AZN' });
    await spend(ctx, usd, food, '100.00', '2026-12-16');

    expect((await spentTile(ctx, 'AZN')).limits[0]).toMatchObject({ spentMinor: 0, remainingMinor: 100000 - 18000 });
  });

  it('adds last month up to the same day, the day itself included, and nothing after it', async () => {
    const { ctx, account, food } = await setupSpent();
    await spend(ctx, account, food, '10.00', '2026-10-31');
    await spend(ctx, account, food, '20.00', '2026-11-01');
    await spend(ctx, account, food, '40.00', '2026-11-08');
    await spend(ctx, account, food, '80.00', '2026-11-09');
    await spend(ctx, account, food, '160.00', '2026-11-30');

    expect((await spentTile(ctx, 'AZN')).lastMonthToDateMinor).toBe(6000);
  });

  it('values each expense in the display currency at the rate of its own date', async () => {
    const { ctx, account, food } = await setupSpent();
    await addRates(ctx, [
      { date: '2026-11-01', aznPerUnit: 1.6 },
      { date: '2026-12-01', aznPerUnit: 1.7 },
      { date: '2026-12-05', aznPerUnit: 1.8 },
    ]);
    await spend(ctx, account, food, '160.00', '2026-11-04');
    await spend(ctx, account, food, '170.00', '2026-12-04');
    await spend(ctx, account, food, '180.00', '2026-12-05');

    expect(await spentTile(ctx, 'USD')).toMatchObject({ totalMinor: 20000, lastMonthToDateMinor: 10000 });
    expect(await spentTile(ctx, 'AZN')).toMatchObject({ totalMinor: 35000, lastMonthToDateMinor: 16000 });
  });

  it('reports spent, remaining and state per limit in its own currency, ordered by category position', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const account = await createAccount(ctx);
    const subs = await createCategory(ctx, 'Subscriptions', 'expense', {
      limitMinor: 5000,
      limitCurrency: 'USD',
      position: 2,
    });
    const groceries = await createCategory(ctx, 'Groceries', 'expense', {
      limitMinor: 50000,
      limitCurrency: 'AZN',
      position: 1,
    });
    await createCategory(ctx, 'Other', 'expense', { position: 3 });
    await spend(ctx, account, groceries, '420.00', '2026-12-03');
    await spend(ctx, account, subs, '85.00', '2026-12-04');

    for (const currency of ['USD', 'AZN']) {
      expect((await spentTile(ctx, currency)).limits).toEqual([
        {
          categoryId: groceries,
          name: 'Groceries',
          limitMinor: 50000,
          currency: 'AZN',
          spentMinor: 42000,
          unpaidBillsMinor: 0,
          remainingMinor: 8000,
          ratio: 0.84,
          state: 'warn',
        },
        {
          categoryId: subs,
          name: 'Subscriptions',
          limitMinor: 5000,
          currency: 'USD',
          spentMinor: 5000,
          unpaidBillsMinor: 0,
          remainingMinor: 0,
          ratio: 1,
          state: 'over',
        },
      ]);
    }
    expect((await spentTile(ctx, 'AZN')).totalMinor).toBe(50500);
  });

  it('leaves out archived categories and income categories from the limits', async () => {
    const ctx = await setup();
    await createCategory(ctx, 'Old', 'expense', { limitMinor: 1000, limitCurrency: 'AZN', archived: true });
    await createCategory(ctx, 'Pay', 'income', { limitMinor: 1000, limitCurrency: 'AZN' });
    await createCategory(ctx, 'Food', 'expense', { limitMinor: 1000, limitCurrency: 'AZN' });

    expect((await spentTile(ctx, 'AZN')).limits.map((limit) => limit.name)).toEqual(['Food']);
  });

  it('converts an expense into the limit currency at the expense date', async () => {
    const ctx = await setup();
    await addRates(ctx, [
      { date: '2026-12-01', aznPerUnit: 1.7 },
      { date: '2026-12-05', aznPerUnit: 1.8 },
    ]);
    const account = await createAccount(ctx);
    const food = await createCategory(ctx, 'Food', 'expense', { limitMinor: 100000, limitCurrency: 'USD' });
    await spend(ctx, account, food, '170.00', '2026-12-04');
    await spend(ctx, account, food, '180.00', '2026-12-05');

    const [limit] = (await spentTile(ctx)).limits;
    expect([limit!.spentMinor, limit!.remainingMinor]).toEqual([20000, 80000]);
  });

  it('counts an expense from a foreign-currency account in an AZN limit', async () => {
    const { ctx, food } = await setupSpent();
    await addRates(ctx);
    const usd = await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '100.00' });
    await spend(ctx, usd, food, '10.00', '2026-12-02');

    const tile = await spentTile(ctx, 'USD');
    expect(tile.limits[0]!.spentMinor).toBe(1700);
    expect(tile.totalMinor).toBe(1000);
  });

  it('never counts income, corrections, transfers or crypto moves as spending', async () => {
    const ctx = await setup();
    await addRates(ctx);
    await seedDefaults(ctx.scope); // set balance files its correction under the seeded Unrecorded category
    const account = await createAccount(ctx);
    const other = await createAccount(ctx, { name: 'Cash', type: 'cash' });
    const food = await createCategory(ctx, 'Food', 'expense', { limitMinor: 100000, limitCurrency: 'AZN' });
    const pay = await createCategory(ctx, 'Pay', 'income');
    await spend(ctx, account, food, '30.00', '2026-12-02');
    const before = await spentTile(ctx, 'AZN');
    const paceBefore = await paceTile(ctx, 'AZN');

    await spend(ctx, account, pay, '500.00', '2026-12-03', 'income');
    const setBalance = await ctx.agent
      .post(`/api/money/accounts/${account}/set-balance`)
      .send({ balance: '100.00', date: '2026-12-04' });
    expect(setBalance.status).toBe(200);
    const transfer = await ctx.agent.post('/api/money/transfers').send({
      fromAccountId: account,
      toAccountId: other,
      amountOut: '50.00',
      amountIn: '50.00',
      date: '2026-12-05',
    });
    expect(transfer.status).toBe(201);
    for (const direction of ['from_crypto', 'to_crypto']) {
      const res = await ctx.agent
        .post('/api/money/crypto-moves')
        .send({ accountId: account, direction, amount: '99.00', date: '2026-12-06' });
      expect(res.status).toBe(201);
    }

    const after = await spentTile(ctx, 'AZN');
    expect(after).toEqual(before);
    expect(after.totalMinor).toBe(3000);
    expect(await paceTile(ctx, 'AZN')).toEqual(paceBefore);
  });

  it('keeps counting spending from an archived account', async () => {
    const { ctx, account, food } = await setupSpent();
    await spend(ctx, account, food, '10.00', '2026-12-02');
    await ctx.deps.db.update(accounts).set({ archived: true }).where(eq(accounts.id, account));

    const tile = await spentTile(ctx, 'AZN');
    expect([tile.totalMinor, tile.limits[0]!.spentMinor]).toEqual([1000, 1000]);
  });

  it('counts amounts as positive money, and an expense without a category in the total but in no limit', async () => {
    const { ctx, account, food } = await setupSpent();
    await spend(ctx, account, food, '12.50', '2026-12-02');
    const [stored] = await ctx.deps.db.select().from(transactions);
    expect(stored!.amountMinor).toBe(-1250);
    await ctx.deps.db.insert(transactions).values({
      userId: ctx.scope.userId,
      accountId: account,
      kind: 'expense',
      amountMinor: -300,
      categoryId: null,
      date: '2026-12-03',
    });

    const tile = await spentTile(ctx, 'AZN');
    expect(tile.totalMinor).toBe(1550);
    expect(tile.limits[0]).toMatchObject({ spentMinor: 1250, remainingMinor: 98750 });
  });

  it('gives a negative remaining amount over the limit', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx);
    const food = await createCategory(ctx, 'Food', 'expense', { limitMinor: 10000, limitCurrency: 'AZN', position: 0 });
    const fun = await createCategory(ctx, 'Fun', 'expense', { limitMinor: 20000, limitCurrency: 'AZN', position: 1 });
    await spend(ctx, account, food, '125.00', '2026-12-02');
    await spend(ctx, account, fun, '50.00', '2026-12-02');

    expect((await spentTile(ctx, 'AZN')).limits.map((l) => [l.remainingMinor, l.state])).toEqual([
      [-2500, 'over'],
      [15000, 'ok'],
    ]);
  });

  it('counts an unpaid bill against its category limit, an overdue one too, and a paid one once, as spent', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx);
    const housing = await createCategory(ctx, 'Housing', 'expense', { limitMinor: 10000, limitCurrency: 'AZN' });
    const bill = (name: string, amount: string, day: number) =>
      addBill(ctx.agent, billBody(housing, { name, amount, currency: 'AZN', schedule: { kind: 'monthly', day } }));
    const rent = await bill('Rent', '40.00', 2);
    await bill('Internet', '25.00', 20);
    const unpaid = await spentTile(ctx, 'AZN');
    expect(unpaid.limits[0]).toMatchObject({ spentMinor: 0, unpaidBillsMinor: 6500, remainingMinor: 3500 });

    const pay = await ctx.agent
      .post(`/api/expenses/months/2026-12/bills/${rent.id}/pay`)
      .send({ accountId: account, amount: '40.00' });
    expect(pay.status).toBe(201);
    const paid = await spentTile(ctx, 'AZN');
    expect(paid.limits[0]).toMatchObject({ spentMinor: 4000, unpaidBillsMinor: 2500, remainingMinor: 3500 });
    expect(paid.totalMinor).toBe(4000);
  });

  it('counts an unpaid one-off bill of this month against its category limit, and a dropped bill not at all', async () => {
    const ctx = await setup();
    const housing = await createCategory(ctx, 'Housing', 'expense', { limitMinor: 20000, limitCurrency: 'AZN' });
    const rent = await addBill(
      ctx.agent,
      billBody(housing, { name: 'Rent', amount: '40.00', currency: 'AZN', schedule: { kind: 'monthly', day: 2 } }),
    );
    await ctx.agent
      .post('/api/expenses/months/2026-12/bills')
      .send({ name: 'Plumber', amount: '60.00', currency: 'AZN', categoryId: housing, dueDate: '2026-12-20' })
      .expect(201);
    expect((await spentTile(ctx, 'AZN')).limits[0]).toMatchObject({ unpaidBillsMinor: 10000, remainingMinor: 10000 });

    await ctx.agent.delete(`/api/expenses/months/2026-12/bills/${rent.id}`).expect(204);
    expect((await spentTile(ctx, 'AZN')).limits[0]).toMatchObject({ unpaidBillsMinor: 6000, remainingMinor: 14000 });
  });

  it('counts only this month’s unpaid bills: a bill due in January stays out', async () => {
    const ctx = await setup('2026-12-28');
    const subs = await createCategory(ctx, 'Subscriptions', 'expense', { limitMinor: 10000, limitCurrency: 'AZN' });
    await addBill(
      ctx.agent,
      billBody(subs, {
        name: 'Spotify',
        amount: '25.00',
        currency: 'AZN',
        schedule: { kind: 'yearly', month: 1, day: 2 },
      }),
    );
    await addBill(
      ctx.agent,
      billBody(subs, { name: 'Claude', amount: '25.00', currency: 'AZN', schedule: { kind: 'monthly', day: 1 } }),
    );

    expect((await spentTile(ctx, 'AZN')).limits[0]).toMatchObject({ unpaidBillsMinor: 2500, remainingMinor: 7500 });
  });

  it('converts an unpaid bill in another currency into the limit currency at today’s rate', async () => {
    const ctx = await setup();
    await addRates(ctx, [
      { date: '2026-12-01', aznPerUnit: 1.7 },
      { date: '2026-12-08', aznPerUnit: 2 },
    ]);
    const subs = await createCategory(ctx, 'Subscriptions', 'expense', { limitMinor: 10000, limitCurrency: 'AZN' });
    await addBill(ctx.agent, billBody(subs, { name: 'Claude', amount: '10.00', currency: 'USD' }));

    expect((await spentTile(ctx, 'AZN')).limits[0]!.unpaidBillsMinor).toBe(2000);
  });

  it('answers rates_missing for this tile only, when an expense from a USD account needs a rate for an AZN limit', async () => {
    const { ctx, food } = await setupSpent();
    const usd = await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '0' });
    await spend(ctx, usd, food, '10.00', '2026-12-02');

    const view = await home(ctx, 'USD');
    expect(view.tiles[EXPENSES_TILES.spent]).toEqual({ ok: false, error: 'rates_missing' });
    // Shown in USD, the expense itself needs no rate.
    expect(view.tiles[EXPENSES_TILES.pace]).toMatchObject({ ok: true });
    expect(view.tiles[EXPENSES_TILES.bills]).toMatchObject({ ok: true });
  });

  it('answers rates_missing for this tile only, when a USD bill needs a rate for an AZN limit', async () => {
    const ctx = await setup();
    const subs = await createCategory(ctx, 'Subscriptions', 'expense', { limitMinor: 10000, limitCurrency: 'AZN' });
    await addBill(ctx.agent, billBody(subs, { name: 'Claude', amount: '10.00', currency: 'USD' }));

    const view = await home(ctx, 'USD');
    expect(view.tiles[EXPENSES_TILES.spent]).toEqual({ ok: false, error: 'rates_missing' });
    expect(view.tiles[EXPENSES_TILES.bills]).toMatchObject({ ok: true });
  });
});

describe('the spending pace tile', () => {
  it('runs this month’s and last month’s totals in the display currency, each expense at its own date’s rate', async () => {
    const ctx = await setup();
    await addRates(ctx, [
      { date: '2026-11-01', aznPerUnit: 1.6 },
      { date: '2026-12-01', aznPerUnit: 1.7 },
      { date: '2026-12-04', aznPerUnit: 1.8 },
    ]);
    const azn = await createAccount(ctx);
    const usd = await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '100.00' });
    const food = await createCategory(ctx, 'Food', 'expense');
    const pay = await createCategory(ctx, 'Pay', 'income');
    await spend(ctx, azn, food, '16.00', '2026-11-03');
    await spend(ctx, usd, food, '5.00', '2026-11-30');
    await spend(ctx, azn, food, '17.00', '2026-12-02');
    await spend(ctx, usd, food, '5.00', '2026-12-04');
    await spend(ctx, azn, pay, '900.00', '2026-12-05', 'income');
    await spend(ctx, azn, food, '99.00', '2026-12-09'); // after today

    const usdTile = await paceTile(ctx, 'USD');
    expect(usdTile.month).toBe('2026-12');
    expect(usdTile.thisMonth).toEqual([0, 1000, 1000, 1500, 1500, 1500, 1500, 1500]);
    expect(usdTile.lastMonth).toHaveLength(30);
    expect(usdTile.lastMonth.slice(0, 3)).toEqual([0, 0, 1000]);
    expect(usdTile.lastMonth[28]).toBe(1000);
    expect(usdTile.lastMonth[29]).toBe(1500);
    expect([usdTile.spentMinor, usdTile.projectedMinor]).toEqual([1500, 5813]);

    const aznTile = await paceTile(ctx, 'AZN');
    expect(aznTile.thisMonth).toEqual([0, 1700, 1700, 2600, 2600, 2600, 2600, 2600]);
    expect(aznTile.lastMonth[29]).toBe(1600 + 800);
    expect(aznTile.projectedMinor).toBe(10075);
  });
});

describe('the goals tile', () => {
  const goalsTile = (ctx: Ctx) => tileData<GoalsWeekTile>(ctx, GOALS_TILES.week);

  async function addGoal(ctx: Ctx, body: Record<string, unknown>, patch?: Record<string, unknown>) {
    const res = await ctx.agent.post('/api/goals').send({ kind: 'week', period: '2026-W50', ...body });
    expect(res.status).toBe(201);
    if (patch) expect((await ctx.agent.patch(`/api/goals/${res.body.id}`).send(patch)).status).toBe(200);
    return res.body.id as string;
  }

  it('gives the goals tile this week’s ticked count and the furthest unfinished numeric goal of this week, month or year', async () => {
    const ctx = await setup();
    await addGoal(ctx, { title: 'Gym' }, { done: true });
    await addGoal(ctx, { title: 'Read 4 books', target: '4', unit: 'books', current: '1' });
    await addGoal(ctx, { title: 'Old', target: '2', current: '2' }, { done: true, archived: true });
    await addGoal(ctx, { period: '2026-W51', title: 'Next week' });
    await addGoal(ctx, {
      kind: 'month',
      period: '2026-12',
      title: 'Save $10k',
      target: '10000',
      unit: '$',
      current: '6200',
    });
    await addGoal(
      ctx,
      { kind: 'year', period: '2026', title: 'Read 24 books', target: '24', current: '22' },
      { done: true },
    );

    expect(await goalsTile(ctx)).toEqual({
      week: '2026-W50',
      done: 1,
      total: 2,
      furthest: { title: 'Save $10k', current: '6200.00', target: '10000.00', unit: '$', percent: 62 },
    });
  });

  it('never picks an archived goal as the furthest, even an unfinished one with the highest percent', async () => {
    const ctx = await setup();
    await addGoal(ctx, { title: 'Archived', target: '10', current: '9' }, { archived: true });
    await addGoal(ctx, { title: 'Live', target: '10', current: '2' });

    expect((await goalsTile(ctx)).furthest).toMatchObject({ title: 'Live', percent: 20 });
  });

  it('gives zeros and no furthest goal without goals', async () => {
    const ctx = await setup();
    await addGoal(ctx, { kind: 'month', period: '2026-12', title: 'Ticked only' });
    await addGoal(ctx, { period: '2026-W49', title: 'Last week', target: '4', current: '1' });

    expect(await goalsTile(ctx)).toEqual({ week: '2026-W50', done: 0, total: 0, furthest: null });
  });

  it('gives a goal past its target as more than 100 percent', async () => {
    const ctx = await setup();
    await addGoal(ctx, { title: 'Run', target: '10', unit: 'km', current: '11' });

    expect((await goalsTile(ctx)).furthest).toMatchObject({ title: 'Run', percent: 110 });
  });

  it('breaks a tie toward the week', async () => {
    const ctx = await setup();
    await addGoal(ctx, { kind: 'year', period: '2026', title: 'Year', target: '10', current: '5' });
    await addGoal(ctx, { kind: 'month', period: '2026-12', title: 'Month', target: '10', current: '5' });
    await addGoal(ctx, { title: 'Week', target: '10', current: '5' });

    expect((await goalsTile(ctx)).furthest).toMatchObject({ title: 'Week', percent: 50 });
  });

  it('on New Year’s Day counts week 53 of the old year beside the new year’s month and year', async () => {
    const ctx = await setup('2027-01-01');
    await addGoal(ctx, { period: '2026-W53', title: 'Gym' }, { done: true });
    await addGoal(ctx, { period: '2026-W53', title: 'Run', target: '10', current: '3' });
    await addGoal(ctx, { period: '2026-W52', title: 'Last week', target: '10', current: '9' });
    await addGoal(ctx, { period: '2027-W01', title: 'Next week', target: '10', current: '9' });
    await addGoal(ctx, { kind: 'month', period: '2026-12', title: 'December', target: '10', current: '8' });
    await addGoal(ctx, { kind: 'month', period: '2027-01', title: 'January', target: '10', current: '4' });
    await addGoal(ctx, { kind: 'year', period: '2026', title: 'Last year', target: '10', current: '7' });
    await addGoal(ctx, { kind: 'year', period: '2027', title: 'This year', target: '10', current: '5' });

    expect(await goalsTile(ctx)).toEqual({
      week: '2026-W53',
      done: 1,
      total: 2,
      furthest: { title: 'This year', current: '5.00', target: '10.00', unit: '', percent: 50 },
    });
  });

  it('breaks a tie between the month and the year toward the month, then goes by position', async () => {
    const ctx = await setup();
    await addGoal(ctx, { kind: 'year', period: '2026', title: 'Year', target: '10', current: '5' });
    await addGoal(ctx, { kind: 'month', period: '2026-12', title: 'Second', target: '10', current: '5' });
    await addGoal(ctx, { kind: 'month', period: '2026-12', title: 'Third', target: '20', current: '10' });
    await addGoal(ctx, { kind: 'month', period: '2026-12', title: 'First', target: '10', current: '5' });
    const { agent } = ctx;
    const month = (await agent.get('/api/goals?kind=month&period=2026-12')).body as { id: string; title: string }[];
    const idOf = (title: string) => month.find((g) => g.title === title)!.id;
    const reorder = await agent
      .post('/api/goals/reorder')
      .send({ kind: 'month', period: '2026-12', ids: [idOf('First'), idOf('Second'), idOf('Third')] });
    expect(reorder.status).toBe(204);

    expect((await goalsTile(ctx)).furthest).toMatchObject({ title: 'First' });
  });
});

describe('the pace and spent tiles beside Analytics', () => {
  it('gives the pace and spent tiles the same figures as Analytics for this month', async () => {
    const ctx = await setup();
    await addRates(ctx, [
      { date: '2026-11-01', aznPerUnit: 1.6 },
      { date: '2026-12-01', aznPerUnit: 1.7 },
      { date: '2026-12-04', aznPerUnit: 1.8 },
    ]);
    const azn = await createAccount(ctx);
    const usd = await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '100.00' });
    const food = await createCategory(ctx, 'Food', 'expense', { limitMinor: 100000, limitCurrency: 'AZN' });
    await spend(ctx, azn, food, '16.00', '2026-10-05');
    await spend(ctx, azn, food, '16.00', '2026-11-03');
    await spend(ctx, usd, food, '5.00', '2026-11-08');
    await spend(ctx, usd, food, '7.00', '2026-11-09');
    await spend(ctx, azn, food, '17.00', '2026-12-02');
    await spend(ctx, usd, food, '5.00', '2026-12-04');
    await spend(ctx, azn, food, '99.00', '2026-12-20'); // after today

    for (const currency of ['USD', 'AZN'] as const) {
      const res = await ctx.agent.get(`/api/expenses/analytics?month=2026-12&currency=${currency}`);
      expect(res.status).toBe(200);
      const { pace } = res.body;
      expect(await paceTile(ctx, currency)).toEqual({
        month: '2026-12',
        spentMinor: pace.spentMinor,
        projectedMinor: pace.projectedMinor,
        thisMonth: pace.thisMonth,
        lastMonth: pace.lastMonth,
      });
      expect(await spentTile(ctx, currency)).toMatchObject({
        month: '2026-12',
        totalMinor: pace.spentMinor,
        comparedTo: pace.comparedTo,
        lastMonthToDateMinor: pace.lastMonthToDateMinor,
      });
    }
    expect((await spentTile(ctx, 'AZN')).lastMonthToDateMinor).toBe(1600 + 800);
  });
});
