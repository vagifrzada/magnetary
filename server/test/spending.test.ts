import { eq } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { fixedClock } from '../src/clock';
import { accounts, categories, fxRates, networthSnapshots } from '../src/db/schema';
import { loggedInAgent, resetDb, seedAll, TEST_TODAY, testDeps, testModules } from './helpers';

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

async function createCategory(
  ctx: Ctx,
  name: string,
  values: { position?: number; archived?: boolean; kind?: 'expense' | 'income' } = {},
): Promise<string> {
  const [row] = await ctx.deps.db
    .insert(categories)
    .values({ name, kind: values.kind ?? 'expense', position: values.position ?? 0, archived: values.archived ?? false })
    .returning();
  return row!.id;
}

async function addRates(ctx: Ctx, rows: { date: string; aznPerUnit: number; code?: string }[] = [{ date: '2026-12-01', aznPerUnit: 1.7 }]) {
  await ctx.deps.db.insert(fxRates).values(rows.map((row) => ({ code: 'USD', ...row })));
}

async function spend(ctx: Ctx, accountId: string, categoryId: string, amount: string, date: string, kind = 'expense') {
  const res = await ctx.agent.post('/api/money/transactions').send({ accountId, kind, amount, categoryId, date });
  expect(res.status).toBe(201);
  return res.body;
}

async function snapshot(ctx: Ctx, date: string, totalUsdMinor: number) {
  await ctx.deps.db.insert(networthSnapshots).values({ date, totalUsdMinor, banksUsdMinor: totalUsdMinor, cryptoUsdMinor: 0 });
}

async function spending(ctx: Ctx, query: string) {
  const res = await ctx.agent.get(`/api/expenses/spending?${query}`);
  expect(res.status).toBe(200);
  return res.body;
}

async function networth(ctx: Ctx, query: string) {
  const res = await ctx.agent.get(`/api/money/networth?${query}`);
  expect(res.status).toBe(200);
  return res.body;
}

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
});

describe('auth and validation', () => {
  it.each(['/api/expenses/spending?currency=USD', '/api/money/networth?currency=USD'])('answers 401 on %s without a session', async (path) => {
    const app = createApp(await testDeps(), testModules());
    const res = await request(app).get(path);
    expect(res.status).toBe(401);
  });

  it.each([
    'currency=USD&months=0',
    'currency=USD&months=25',
    'currency=USD&months=abc',
    'currency=USD&months=1.5',
    'months=3',
    'currency=EUR',
    'currency=usd',
    'currency=',
  ])('answers 400 on /api/expenses/spending?%s', async (query) => {
    const ctx = await setup();
    const res = await ctx.agent.get(`/api/expenses/spending?${query}`);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });

  it.each([
    'currency=USD&days=0',
    'currency=USD&days=731',
    'currency=USD&days=abc',
    'currency=USD&days=1.5',
    'days=30',
    'currency=EUR',
    'currency=',
  ])('answers 400 on /api/money/networth?%s', async (query) => {
    const ctx = await setup();
    const res = await ctx.agent.get(`/api/money/networth?${query}`);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });

  it('accepts the edges months=1, months=24, days=1 and days=730', async () => {
    const ctx = await setup();
    expect((await spending(ctx, 'currency=USD&months=1')).months).toHaveLength(1);
    expect((await spending(ctx, 'currency=USD&months=24')).months).toHaveLength(24);
    await networth(ctx, 'currency=USD&days=1');
    await networth(ctx, 'currency=USD&days=730');
  });
});

describe('GET /api/expenses/spending', () => {
  it('fills the months and leaves the rest empty on an empty database', async () => {
    const ctx = await setup();
    expect(await spending(ctx, 'currency=AZN')).toEqual({
      months: ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'],
      categories: [],
      totals: [0, 0, 0, 0, 0, 0],
    });
  });

  it('defaults to 6 months and ends with the current month in Asia/Baku', async () => {
    const ctx = await setup('2027-01-15');
    const body = await spending(ctx, 'currency=USD');
    expect(body.months).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01']);
  });

  it('orders months from oldest to newest across a year boundary for a long window', async () => {
    const ctx = await setup('2026-02-10');
    const body = await spending(ctx, 'currency=USD&months=4');
    expect(body.months).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });

  it('gives exact totals over two months with an AZN and a USD expense, each at its own date', async () => {
    const ctx = await setup();
    await addRates(ctx, [
      { date: '2026-11-01', aznPerUnit: 1.6 },
      { date: '2026-12-01', aznPerUnit: 1.7 },
    ]);
    const azn = await createAccount(ctx, { openingBalance: '1000.00' });
    const usd = await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '1000.00' });
    const food = await createCategory(ctx, 'Groceries', { position: 0 });
    await spend(ctx, azn, food, '25.50', '2026-11-20');
    await spend(ctx, usd, food, '100.00', '2026-11-21');
    await spend(ctx, usd, food, '100.00', '2026-12-02');
    await spend(ctx, azn, food, '10.00', '2026-12-03');

    const body = await spending(ctx, 'currency=AZN&months=2');
    expect(body).toEqual({
      months: ['2026-11', '2026-12'],
      categories: [{ categoryId: food, name: 'Groceries', totals: [2550 + 16000, 17000 + 1000] }],
      totals: [18550, 18000],
    });
  });

  it('converts into USD in the display currency', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const azn = await createAccount(ctx);
    const food = await createCategory(ctx, 'Groceries');
    await spend(ctx, azn, food, '170.00', '2026-12-02');
    expect((await spending(ctx, 'currency=USD&months=1')).totals).toEqual([10000]);
  });

  it('orders categories by position, not by name or spend', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx);
    const zeta = await createCategory(ctx, 'Zeta', { position: 0 });
    const alpha = await createCategory(ctx, 'Alpha', { position: 2 });
    const mid = await createCategory(ctx, 'Mid', { position: 1 });
    await spend(ctx, account, zeta, '1.00', '2026-12-02');
    await spend(ctx, account, alpha, '500.00', '2026-12-02');
    await spend(ctx, account, mid, '20.00', '2026-12-02');
    const body = await spending(ctx, 'currency=AZN&months=1');
    expect(body.categories.map((c: { name: string }) => c.name)).toEqual(['Zeta', 'Mid', 'Alpha']);
    expect(body.totals).toEqual([52100]);
  });

  it('leaves out categories that are zero in every month and keeps one that has spending in any month', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx);
    const used = await createCategory(ctx, 'Used', { position: 0 });
    const early = await createCategory(ctx, 'Early only', { position: 1 });
    await createCategory(ctx, 'Never used', { position: 2 });
    await spend(ctx, account, used, '5.00', '2026-12-02');
    await spend(ctx, account, early, '7.00', '2026-08-02');
    const body = await spending(ctx, 'currency=AZN&months=6');
    expect(body.categories).toEqual([
      { categoryId: used, name: 'Used', totals: [0, 0, 0, 0, 0, 500] },
      { categoryId: early, name: 'Early only', totals: [0, 700, 0, 0, 0, 0] },
    ]);
    expect(body.totals).toEqual([0, 700, 0, 0, 0, 500]);
  });

  it('leaves out a category whose only spending is outside the window', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx);
    const old = await createCategory(ctx, 'Old');
    await spend(ctx, account, old, '5.00', '2026-05-31');
    const body = await spending(ctx, 'currency=AZN&months=6');
    expect(body.categories).toEqual([]);
    expect(body.totals).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('keeps an archived category that had spending', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx);
    const old = await createCategory(ctx, 'Old gym', { archived: true });
    await spend(ctx, account, old, '40.00', '2026-11-05');
    const body = await spending(ctx, 'currency=AZN&months=2');
    expect(body.categories).toEqual([{ categoryId: old, name: 'Old gym', totals: [4000, 0] }]);
  });

  it('keeps spending from an archived account', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx, { openingBalance: '0.00' });
    const food = await createCategory(ctx, 'Food');
    await spend(ctx, account, food, '10.00', '2026-12-02');
    await ctx.deps.db.update(accounts).set({ archived: true }).where(eq(accounts.id, account));
    expect((await spending(ctx, 'currency=AZN&months=1')).totals).toEqual([1000]);
  });

  it('puts an expense on the first and the last day of a month in that month', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx);
    const food = await createCategory(ctx, 'Food');
    await spend(ctx, account, food, '1.00', '2026-11-01');
    await spend(ctx, account, food, '2.00', '2026-11-30');
    await spend(ctx, account, food, '4.00', '2026-12-01');
    await spend(ctx, account, food, '8.00', '2026-12-31');
    const body = await spending(ctx, 'currency=AZN&months=2');
    expect(body.categories[0].totals).toEqual([300, 1200]);
  });

  it('leaves out an expense dated before the window and after the current month', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx);
    const food = await createCategory(ctx, 'Food');
    await spend(ctx, account, food, '1.00', '2026-10-31');
    await spend(ctx, account, food, '2.00', '2027-01-01');
    await spend(ctx, account, food, '4.00', '2026-11-01');
    const body = await spending(ctx, 'currency=AZN&months=2');
    expect(body.categories[0].totals).toEqual([400, 0]);
  });

  it('gives only the current month for months=1', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx);
    const food = await createCategory(ctx, 'Food');
    await spend(ctx, account, food, '3.00', '2026-11-30');
    await spend(ctx, account, food, '5.00', '2026-12-01');
    expect(await spending(ctx, 'currency=AZN&months=1')).toEqual({
      months: ['2026-12'],
      categories: [{ categoryId: food, name: 'Food', totals: [500] }],
      totals: [500],
    });
  });

  it('never counts income, corrections, transfers or crypto moves', async () => {
    const ctx = await setup();
    await addRates(ctx);
    await seedAll();
    const account = await createAccount(ctx);
    const other = await createAccount(ctx, { name: 'Cash', type: 'cash' });
    const food = await createCategory(ctx, 'Food');
    const salary = await createCategory(ctx, 'Pay', { kind: 'income' });
    await spend(ctx, account, food, '30.00', '2026-12-02');
    await spend(ctx, account, salary, '500.00', '2026-12-03', 'income');
    const setBalance = await ctx.agent.post(`/api/money/accounts/${account}/set-balance`).send({ balance: '100.00', date: '2026-12-04' });
    expect(setBalance.status).toBe(200);
    const transfer = await ctx.agent
      .post('/api/money/transfers')
      .send({ fromAccountId: account, toAccountId: other, amountOut: '50.00', amountIn: '50.00', date: '2026-12-05' });
    expect(transfer.status).toBe(201);
    for (const direction of ['from_crypto', 'to_crypto']) {
      const res = await ctx.agent.post('/api/money/crypto-moves').send({ accountId: account, direction, amount: '99.00', date: '2026-12-06' });
      expect(res.status).toBe(201);
    }

    const body = await spending(ctx, 'currency=AZN&months=1');
    expect(body.categories).toEqual([{ categoryId: food, name: 'Food', totals: [3000] }]);
    expect(body.totals).toEqual([3000]);
  });

  it('answers 503 rates_missing when a USD expense needs a rate that is not stored', async () => {
    const ctx = await setup();
    const usd = await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '100.00' });
    const food = await createCategory(ctx, 'Food');
    await spend(ctx, usd, food, '10.00', '2026-12-02');
    const res = await ctx.agent.get('/api/expenses/spending?currency=AZN');
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('rates_missing');
  });

  it('needs no rates when everything is in the display currency', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx);
    const food = await createCategory(ctx, 'Food');
    await spend(ctx, account, food, '10.00', '2026-12-02');
    expect((await spending(ctx, 'currency=AZN&months=1')).totals).toEqual([1000]);
  });
});

describe('GET /api/money/networth', () => {
  it('gives an empty list when there are no snapshots', async () => {
    const ctx = await setup();
    expect(await networth(ctx, 'currency=AZN')).toEqual([]);
    expect(await networth(ctx, 'currency=USD')).toEqual([]);
  });

  it('converts a snapshot of 10000 USD into 17000 AZN', async () => {
    const ctx = await setup();
    await addRates(ctx);
    await snapshot(ctx, '2026-12-05', 10000);
    expect(await networth(ctx, 'currency=AZN')).toEqual([{ date: '2026-12-05', totalMinor: 17000 }]);
    expect(await networth(ctx, 'currency=USD')).toEqual([{ date: '2026-12-05', totalMinor: 10000 }]);
  });

  it('converts each point at the rate of its own date', async () => {
    const ctx = await setup();
    await addRates(ctx, [
      { date: '2026-11-01', aznPerUnit: 1.6 },
      { date: '2026-12-01', aznPerUnit: 1.7 },
    ]);
    await snapshot(ctx, '2026-11-30', 10000);
    await snapshot(ctx, '2026-12-05', 10000);
    expect(await networth(ctx, 'currency=AZN')).toEqual([
      { date: '2026-11-30', totalMinor: 16000 },
      { date: '2026-12-05', totalMinor: 17000 },
    ]);
  });

  it('lists only existing snapshot days, oldest first, without filling gaps', async () => {
    const ctx = await setup();
    await snapshot(ctx, '2026-12-07', 300);
    await snapshot(ctx, '2026-12-01', 100);
    await snapshot(ctx, '2026-12-04', 200);
    expect(await networth(ctx, 'currency=USD')).toEqual([
      { date: '2026-12-01', totalMinor: 100 },
      { date: '2026-12-04', totalMinor: 200 },
      { date: '2026-12-07', totalMinor: 300 },
    ]);
  });

  it('counts days as a window of that many days ending today', async () => {
    const ctx = await setup();
    await snapshot(ctx, '2026-12-05', 1);
    await snapshot(ctx, '2026-12-06', 2);
    await snapshot(ctx, '2026-12-08', 3);
    expect((await networth(ctx, 'currency=USD&days=1')).map((p: { date: string }) => p.date)).toEqual(['2026-12-08']);
    expect((await networth(ctx, 'currency=USD&days=3')).map((p: { date: string }) => p.date)).toEqual(['2026-12-06', '2026-12-08']);
    expect((await networth(ctx, 'currency=USD&days=4')).map((p: { date: string }) => p.date)).toEqual([
      '2026-12-05',
      '2026-12-06',
      '2026-12-08',
    ]);
  });

  it('defaults to 365 days', async () => {
    const ctx = await setup();
    await snapshot(ctx, '2025-12-09', 1);
    await snapshot(ctx, '2025-12-08', 2);
    expect((await networth(ctx, 'currency=USD')).map((p: { date: string }) => p.date)).toEqual(['2025-12-09']);
  });

  it('leaves out a snapshot dated after today', async () => {
    const ctx = await setup();
    await snapshot(ctx, '2026-12-09', 1);
    await snapshot(ctx, '2026-12-08', 2);
    expect(await networth(ctx, 'currency=USD')).toEqual([{ date: '2026-12-08', totalMinor: 2 }]);
  });

  it('answers 503 rates_missing when AZN is asked for and no rate is stored', async () => {
    const ctx = await setup();
    await snapshot(ctx, '2026-12-05', 10000);
    const res = await ctx.agent.get('/api/money/networth?currency=AZN');
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('rates_missing');
  });

  it('needs no rates for USD', async () => {
    const ctx = await setup();
    await snapshot(ctx, '2026-12-05', 10000);
    expect(await networth(ctx, 'currency=USD')).toEqual([{ date: '2026-12-05', totalMinor: 10000 }]);
  });
});

describe('GET /api/board change since last month', () => {
  it('is the current total minus the 2026-11-30 snapshot', async () => {
    const ctx = await setup();
    await addRates(ctx);
    await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '120.00' });
    await snapshot(ctx, '2026-11-30', 10000);
    const res = await ctx.agent.get('/api/board?currency=USD');
    expect(res.status).toBe(200);
    expect(res.body.netWorth.totalMinor).toBe(12000);
    expect(res.body.netWorth.changeMonthMinor).toBe(2000);
  });
});
