import type { AnalyticsView, DisplayCurrency } from '@magnetary/shared';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './support/app';
import { fixedClock } from './support/clock';
import { fxRates } from './support/schema';
import { addAccount, categoryId, monthOn, payRow, seedTestBills } from './expenses-helpers';
import { loggedInAgent, resetDb, seedAll, TEST_TODAY, testDeps, testScope } from './helpers';

async function setup(today = TEST_TODAY) {
  const deps = await testDeps({ clock: fixedClock(today) });
  const app = createApp(deps);
  return { deps, app, agent: await loggedInAgent(app) };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

async function addRates(ctx: Ctx): Promise<void> {
  await ctx.deps.db.insert(fxRates).values([{ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 }]);
}

/** Records a transaction of `kind` through the API. */
async function record(ctx: Ctx, body: Record<string, unknown>): Promise<void> {
  const res = await ctx.agent.post('/api/money/transactions').send({ kind: 'expense', ...body });
  expect(res.status).toBe(201);
}

async function analytics(ctx: Ctx, month = '2026-12', currency: DisplayCurrency = 'USD'): Promise<AnalyticsView> {
  const res = await ctx.agent.get(`/api/expenses/analytics?month=${month}&currency=${currency}`);
  expect(res.status).toBe(200);
  return res.body;
}

beforeEach(async () => {
  await resetDb((await testDeps()).db);
  await seedAll();
  await seedTestBills(await testScope());
});

describe('GET /api/expenses/analytics', () => {
  /** Dec 2 Groceries $40.00, Dec 4 Headphones 340.00 ₼ in Shopping, and Claude ($100.00) paid on Dec 1. */
  async function december(ctx: Ctx) {
    await addRates(ctx);
    const usd = await addAccount(ctx.agent, 'USD', 'Cash USD');
    const azn = await addAccount(ctx.agent, 'AZN', 'Kapital AZN');
    const db = ctx.deps.db;
    await record(ctx, {
      accountId: usd.id,
      categoryId: await categoryId(db, 'Groceries'),
      amount: '40.00',
      date: '2026-12-02',
    });
    await record(ctx, {
      accountId: azn.id,
      categoryId: await categoryId(db, 'Shopping'),
      amount: '340.00',
      date: '2026-12-04',
      note: 'Headphones',
    });
    const claude = (await monthOn(ctx.agent, '2026-12')).bills.find((bill) => bill.name === 'Claude')!;
    const paid = await payRow(ctx.agent, claude, '2026-12', usd.id, { date: '2026-12-01' });
    expect(paid.status).toBe(201);
    return { usd, azn };
  }

  it('answers every chart for the month in the display currency', async () => {
    const ctx = await setup();
    await december(ctx);

    const usd = await analytics(ctx);
    expect(usd).toMatchObject({ month: '2026-12', currency: 'USD', state: 'current', asOf: TEST_TODAY });
    expect(usd.pace).toMatchObject({
      spentMinor: 34000,
      projectedMinor: 131750,
      comparedTo: '2026-11-08',
      lastMonthToDateMinor: 0,
    });
    expect(usd.pace.thisMonth).toEqual([10000, 14000, 14000, 34000, 34000, 34000, 34000, 34000]);
    expect(usd.pace.lastMonth).toHaveLength(30);
    expect(usd.categories.map((c) => [c.name, c.spentMinor, c.over])).toEqual([
      ['Shopping', 20000, false],
      ['Subscriptions', 10000, false],
      ['Groceries', 4000, false],
    ]);
    expect(usd.months.map((m) => m.month)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(usd.months.map((m) => m.spentMinor)).toEqual([0, 0, 0, 0, 0, 34000]);
    expect(usd.calendar).toEqual({
      days: [10000, 4000, 0, 20000, 0, 0, 0, 0],
      costliest: { weekday: 5, averageMinor: 20000 },
    });
    expect(usd.bills).toEqual({ billsMinor: 10000, otherMinor: 24000 });
    expect(usd.income).toEqual([
      { month: '2026-10', incomeMinor: 0, spentMinor: 0 },
      { month: '2026-11', incomeMinor: 0, spentMinor: 0 },
      { month: '2026-12', incomeMinor: 0, spentMinor: 34000 },
    ]);
    expect(usd.biggest).toHaveLength(3);
    expect(usd.biggest[0]).toMatchObject({
      title: 'Headphones',
      categoryName: 'Shopping',
      date: '2026-12-04',
      accountName: 'Kapital AZN',
      amountMinor: 20000,
      nativeMinor: 34000,
      nativeCurrency: 'AZN',
    });

    const azn = await analytics(ctx, '2026-12', 'AZN');
    expect(azn.currency).toBe('AZN');
    expect(azn.pace.spentMinor).toBe(57800);
    expect(azn.categories.map((c) => [c.name, c.spentMinor])).toEqual([
      ['Shopping', 34000],
      ['Subscriptions', 17000],
      ['Groceries', 6800],
    ]);
    expect(azn.bills).toEqual({ billsMinor: 17000, otherMinor: 40800 });
    expect(azn.biggest[0]).toMatchObject({ amountMinor: 34000, nativeMinor: 34000, nativeCurrency: 'AZN' });
  });

  it('counts only expense rows', async () => {
    // January 8th, so December is a past month and its income shows.
    const ctx = await setup('2027-01-08');
    await addRates(ctx);
    const usd = await addAccount(ctx.agent, 'USD', 'Cash USD');
    const other = await addAccount(ctx.agent, 'USD', 'Wise');
    const groceries = await categoryId(ctx.deps.db, 'Groceries');
    const salary = await categoryId(ctx.deps.db, 'Salary');
    await record(ctx, { accountId: usd.id, categoryId: groceries, amount: '30.00', date: '2026-12-02' });
    const before = await analytics(ctx);

    await record(ctx, { accountId: usd.id, categoryId: salary, amount: '500.00', date: '2026-12-03', kind: 'income' });
    const setBalance = await ctx.agent
      .post(`/api/money/accounts/${usd.id}/set-balance`)
      .send({ balance: '100.00', date: '2026-12-04' });
    expect(setBalance.status).toBe(200);
    await ctx.agent
      .post('/api/money/transfers')
      .send({
        fromAccountId: usd.id,
        toAccountId: other.id,
        amountOut: '50.00',
        amountIn: '50.00',
        date: '2026-12-05',
      })
      .expect(201);
    for (const direction of ['from_crypto', 'to_crypto']) {
      await ctx.agent
        .post('/api/money/crypto-moves')
        .send({ accountId: usd.id, direction, amount: '99.00', date: '2026-12-06' })
        .expect(201);
    }

    const after = await analytics(ctx);
    expect({ ...after, income: before.income }).toEqual(before);
    expect(after.pace.spentMinor).toBe(3000);
    expect(after.income.at(-1)).toEqual({ month: '2026-12', incomeMinor: 50000, spentMinor: 3000 });
    expect(after.biggest).toHaveLength(1);
  });

  it('counts nothing dated after today in any chart, and a later month stays out of this one', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const usd = await addAccount(ctx.agent, 'USD', 'Cash USD');
    const groceries = await categoryId(ctx.deps.db, 'Groceries');
    await record(ctx, { accountId: usd.id, categoryId: groceries, amount: '10.00', date: '2026-12-08' });
    await record(ctx, { accountId: usd.id, categoryId: groceries, amount: '99.00', date: '2026-12-09' });
    await record(ctx, { accountId: usd.id, categoryId: groceries, amount: '88.00', date: '2027-01-02' });

    const view = await analytics(ctx);
    expect(view.pace.spentMinor).toBe(1000);
    expect(view.categories).toEqual([{ categoryId: groceries, name: 'Groceries', spentMinor: 1000, over: false }]);
    expect(view.months.at(-1)).toEqual({ month: '2026-12', spentMinor: 1000 });
    expect(view.calendar.days).toHaveLength(8);
    expect(view.bills).toEqual({ billsMinor: 0, otherMinor: 1000 });
    expect(view.biggest.map((e) => e.amountMinor)).toEqual([1000]);
  });

  it('ends the three months of income with the month on screen, this month through today', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const azn = await addAccount(ctx.agent, 'AZN', 'Kapital AZN');
    const salary = await categoryId(ctx.deps.db, 'Salary');
    const groceries = await categoryId(ctx.deps.db, 'Groceries');
    for (const [date, amount] of [
      ['2026-08-31', '17.00'],
      ['2026-09-01', '34.00'],
      ['2026-10-15', '51.00'],
      ['2026-11-30', '68.00'],
      ['2026-12-01', '85.00'],
      ['2026-12-09', '102.00'],
    ] as const) {
      await record(ctx, { accountId: azn.id, categoryId: salary, amount, date, kind: 'income' });
    }
    await record(ctx, { accountId: azn.id, categoryId: groceries, amount: '17.00', date: '2026-10-02' });

    expect((await analytics(ctx)).income).toEqual([
      { month: '2026-10', incomeMinor: 3000, spentMinor: 1000 },
      { month: '2026-11', incomeMinor: 4000, spentMinor: 0 },
      { month: '2026-12', incomeMinor: 5000, spentMinor: 0 },
    ]);
    expect((await analytics(ctx, '2026-10')).income).toEqual([
      { month: '2026-08', incomeMinor: 1000, spentMinor: 0 },
      { month: '2026-09', incomeMinor: 2000, spentMinor: 0 },
      { month: '2026-10', incomeMinor: 3000, spentMinor: 1000 },
    ]);
  });

  it('shows a past month in full, with no projection and against the whole month before', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const usd = await addAccount(ctx.agent, 'USD', 'Cash USD');
    const groceries = await categoryId(ctx.deps.db, 'Groceries');
    await record(ctx, { accountId: usd.id, categoryId: groceries, amount: '5.00', date: '2026-10-31' });
    await record(ctx, { accountId: usd.id, categoryId: groceries, amount: '20.00', date: '2026-11-30' });
    await record(ctx, { accountId: usd.id, categoryId: groceries, amount: '70.00', date: '2026-12-01' });

    const view = await analytics(ctx, '2026-11');
    expect(view).toMatchObject({ state: 'past', asOf: '2026-11-30' });
    expect(view.pace).toMatchObject({ spentMinor: 2000, projectedMinor: null, comparedTo: '2026-10-31' });
    expect(view.pace.lastMonthToDateMinor).toBe(500);
    expect(view.pace.thisMonth).toHaveLength(30);
    expect(view.pace.lastMonth).toHaveLength(31);
    expect(view.calendar.days).toHaveLength(30);
    expect(view.months.map((m) => [m.month, m.spentMinor])).toEqual([
      ['2026-06', 0],
      ['2026-07', 0],
      ['2026-08', 0],
      ['2026-09', 0],
      ['2026-10', 500],
      ['2026-11', 2000],
    ]);
  });

  it('counts an early payment in the month it was paid', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const usd = await addAccount(ctx.agent, 'USD', 'Cash USD');
    const claude = (await monthOn(ctx.agent, '2027-01')).bills.find((bill) => bill.name === 'Claude')!;
    const paid = await payRow(ctx.agent, claude, '2027-01', usd.id);
    expect(paid.status).toBe(201);
    expect(paid.body.paid.date).toBe(TEST_TODAY);

    const view = await analytics(ctx);
    expect(view.bills).toEqual({ billsMinor: 10000, otherMinor: 0 });
    expect(view.pace.spentMinor).toBe(10000);
  });

  it('keeps the name of an archived category', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const usd = await addAccount(ctx.agent, 'USD', 'Cash USD');
    const groceries = await categoryId(ctx.deps.db, 'Groceries');
    await record(ctx, { accountId: usd.id, categoryId: groceries, amount: '10.00', date: '2026-12-02' });
    await ctx.agent.patch(`/api/money/categories/${groceries}`).send({ archived: true }).expect(200);

    expect((await analytics(ctx)).categories).toEqual([
      { categoryId: groceries, name: 'Groceries', spentMinor: 1000, over: false },
    ]);
  });

  it('gives zeros and empty lists for a month with nothing in it', async () => {
    const ctx = await setup('2027-01-01');
    const view = await analytics(ctx, '2027-01');
    expect(view.pace).toEqual({
      spentMinor: 0,
      thisMonth: [0],
      lastMonth: Array.from({ length: 31 }, () => 0),
      comparedTo: '2026-12-01',
      lastMonthToDateMinor: 0,
      projectedMinor: 0,
    });
    expect(view.categories).toEqual([]);
    expect(view.months).toHaveLength(6);
    expect(view.months.every((m) => m.spentMinor === 0)).toBe(true);
    expect(view.calendar).toEqual({ days: [0], costliest: null });
    expect(view.bills).toEqual({ billsMinor: 0, otherMinor: 0 });
    expect(view.income.map((m) => [m.month, m.incomeMinor, m.spentMinor])).toEqual([
      ['2026-11', 0, 0],
      ['2026-12', 0, 0],
      ['2027-01', 0, 0],
    ]);
    expect(view.biggest).toEqual([]);

    const past = await analytics(ctx, '2026-11', 'AZN');
    expect(past.pace.projectedMinor).toBeNull();
    expect(past.pace.spentMinor).toBe(0);
  });

  it('answers 400 month_in_future after this month, 400 for a bad month or currency, 503 rates_missing in AZN before any rate, and 401 without a session', async () => {
    const ctx = await setup();
    const future = await ctx.agent.get('/api/expenses/analytics?month=2027-01&currency=USD');
    expect([future.status, future.body]).toEqual([400, { error: 'month_in_future' }]);

    for (const query of [
      'month=2026-13&currency=USD',
      'month=December&currency=USD',
      'currency=USD',
      'month=2026-12&currency=EUR',
      'month=2026-12',
    ]) {
      const res = await ctx.agent.get(`/api/expenses/analytics?${query}`);
      expect([query, res.status, res.body.error]).toEqual([query, 400, 'validation']);
    }

    const usd = await addAccount(ctx.agent, 'USD', 'Cash USD');
    await record(ctx, {
      accountId: usd.id,
      categoryId: await categoryId(ctx.deps.db, 'Groceries'),
      amount: '10.00',
      date: '2026-12-02',
    });
    const missing = await ctx.agent.get('/api/expenses/analytics?month=2026-12&currency=AZN');
    expect([missing.status, missing.body.error]).toEqual([503, 'rates_missing']);
    expect((await ctx.agent.get('/api/expenses/analytics?month=2026-12&currency=USD')).status).toBe(200);

    const anonymous = await request(ctx.app).get('/api/expenses/analytics?month=2026-12&currency=USD');
    expect([anonymous.status, anonymous.body]).toEqual([401, { error: 'unauthorized' }]);
  });
});
