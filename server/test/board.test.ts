import { eq } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { accounts, categories, fxRates, networthSnapshots } from '../src/db/schema';
import { fixedClock } from '../src/clock';
import { loggedInAgent, resetDb, seedAll, TEST_TODAY, testDeps, testModules } from './helpers';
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

async function createCategory(
  ctx: Ctx,
  name: string,
  values: { limitMinor?: number; limitCurrency?: 'USD' | 'AZN'; position?: number; archived?: boolean; kind?: 'expense' | 'income' } = {},
): Promise<string> {
  const [row] = await ctx.deps.db
    .insert(categories)
    .values({
      name,
      kind: values.kind ?? 'expense',
      limitMinor: values.limitMinor ?? null,
      limitCurrency: values.limitCurrency ?? null,
      position: values.position ?? 0,
      archived: values.archived ?? false,
    })
    .returning();
  return row!.id;
}

async function addRates(ctx: Ctx, rows: { date: string; aznPerUnit: number }[] = [{ date: '2026-12-01', aznPerUnit: 1.7 }]) {
  await ctx.deps.db.insert(fxRates).values(rows.map((row) => ({ ...row, code: 'USD' })));
}

async function spend(ctx: Ctx, accountId: string, categoryId: string, amount: string, date: string, kind = 'expense') {
  const res = await ctx.agent.post('/api/money/transactions').send({ accountId, kind, amount, categoryId, date });
  expect(res.status).toBe(201);
  return res.body;
}

async function createBill(ctx: Ctx, categoryId: string, body: Record<string, unknown> = {}): Promise<string> {
  const res = await ctx.agent.post('/api/expenses/bills').send({
    name: 'Internet',
    amount: '25.00',
    currency: 'AZN',
    categoryId,
    schedule: { kind: 'monthly', day: 15 },
    ...body,
  });
  expect(res.status).toBe(201);
  return res.body.id;
}

async function board(ctx: Ctx, currency = 'USD') {
  const res = await ctx.agent.get(`/api/board?currency=${currency}`);
  expect(res.status).toBe(200);
  return res.body;
}

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
});

describe('GET /api/board validation and auth', () => {
  it('answers 401 without a session', async () => {
    const ctx = await setup();
    const res = await request(ctx.app).get('/api/board?currency=USD');
    expect(res.status).toBe(401);
  });

  it.each([['', 'a missing currency'], ['?currency=EUR', 'an unsupported currency'], ['?currency=usd', 'a lower-case currency'], ['?currency=', 'an empty currency']])(
    'answers 400 validation for %s (%s)',
    async (query) => {
      const ctx = await setup();
      const res = await ctx.agent.get(`/api/board${query}`);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('validation');
    },
  );
});

describe('GET /api/board', () => {
  it('answers zeros and empty lists on an empty database, without needing any rate', async () => {
    const ctx = await setup();
    expect(await board(ctx, 'AZN')).toEqual({
      today: '2026-12-08',
      month: '2026-12',
      currency: 'AZN',
      netWorth: { totalMinor: 0, banksMinor: 0, cryptoMinor: 0, changeMonthMinor: null },
      limits: [],
      leftToSpendMinor: 0,
      comingUp: [],
      bills: { paid: 0, total: 0 },
    });
  });

  it('shows the month of the clock, not of the system date', async () => {
    const ctx = await setup('2027-02-03');
    const body = await board(ctx);
    expect([body.today, body.month]).toEqual(['2027-02-03', '2027-02']);
  });

  it('reports spent, remaining and state per limit, ordered by category position', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const account = await createAccount(ctx);
    const subs = await createCategory(ctx, 'Subscriptions', { limitMinor: 5000, limitCurrency: 'USD', position: 2 });
    const groceries = await createCategory(ctx, 'Groceries', { limitMinor: 50000, limitCurrency: 'AZN', position: 1 });
    await createCategory(ctx, 'Other', { position: 3 });
    await spend(ctx, account, groceries, '420.00', '2026-12-03');
    await spend(ctx, account, subs, '85.00', '2026-12-04');

    const body = await board(ctx);
    expect(body.limits).toEqual([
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
    expect(body.leftToSpendMinor).toBe(4706);
  });

  it('leaves out archived categories', async () => {
    const ctx = await setup();
    await createCategory(ctx, 'Old', { limitMinor: 1000, limitCurrency: 'AZN', archived: true });
    await createCategory(ctx, 'Food', { limitMinor: 1000, limitCurrency: 'AZN' });
    expect((await board(ctx, 'AZN')).limits.map((l: { name: string }) => l.name)).toEqual(['Food']);
  });

  it('does not count an expense dated in November in December, but counts the first and last day of December', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx);
    const food = await createCategory(ctx, 'Food', { limitMinor: 100000, limitCurrency: 'AZN' });
    await spend(ctx, account, food, '10.00', '2026-11-30');
    await spend(ctx, account, food, '20.00', '2026-12-01');
    await spend(ctx, account, food, '40.00', '2026-12-31');
    await spend(ctx, account, food, '80.00', '2027-01-01');
    expect((await board(ctx, 'AZN')).limits[0].spentMinor).toBe(6000);
  });

  it('converts an expense into the limit currency at the expense date', async () => {
    const ctx = await setup();
    await addRates(ctx, [
      { date: '2026-12-01', aznPerUnit: 1.7 },
      { date: '2026-12-05', aznPerUnit: 1.8 },
    ]);
    const account = await createAccount(ctx);
    const food = await createCategory(ctx, 'Food', { limitMinor: 100000, limitCurrency: 'USD' });
    await spend(ctx, account, food, '170.00', '2026-12-04');
    await spend(ctx, account, food, '180.00', '2026-12-05');
    const [limit] = (await board(ctx)).limits;
    expect(limit.spentMinor).toBe(20000);
    expect(limit.remainingMinor).toBe(80000);
  });

  it('counts an expense made in a foreign-currency account in the AZN limit', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const usd = await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '100.00' });
    const food = await createCategory(ctx, 'Food', { limitMinor: 100000, limitCurrency: 'AZN' });
    await spend(ctx, usd, food, '10.00', '2026-12-02');
    expect((await board(ctx, 'AZN')).limits[0].spentMinor).toBe(1700);
  });

  it('does not count income, corrections, transfers or crypto moves as spending', async () => {
    const ctx = await setup();
    await addRates(ctx);
    await seedAll(); // set balance files its correction under the seeded Unrecorded category
    const account = await createAccount(ctx);
    const other = await createAccount(ctx, { name: 'Cash', type: 'cash' });
    const food = await createCategory(ctx, 'Food', { limitMinor: 100000, limitCurrency: 'AZN' });
    const salary = await createCategory(ctx, 'Pay', { kind: 'income' });
    await spend(ctx, account, food, '30.00', '2026-12-02');
    const before = await board(ctx);

    await spend(ctx, account, salary, '500.00', '2026-12-03', 'income');
    const setBalance = await ctx.agent
      .post(`/api/money/accounts/${account}/set-balance`)
      .send({ balance: '100.00', date: '2026-12-04' });
    expect(setBalance.status).toBe(200);
    expect(
      (
        await ctx.agent
          .post('/api/money/transfers')
          .send({ fromAccountId: account, toAccountId: other, amountOut: '50.00', amountIn: '50.00', date: '2026-12-05' })
      ).status,
    ).toBe(201);
    for (const direction of ['from_crypto', 'to_crypto']) {
      const res = await ctx.agent
        .post('/api/money/crypto-moves')
        .send({ accountId: account, direction, amount: '99.00', date: '2026-12-06' });
      expect(res.status).toBe(201);
    }

    const after = await board(ctx);
    expect(after.limits).toEqual(before.limits);
    expect(after.leftToSpendMinor).toBe(before.leftToSpendMinor);
    expect(after.limits[0].spentMinor).toBe(3000);
  });

  it('keeps counting spending from an archived account', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx, { openingBalance: '0.00' });
    const food = await createCategory(ctx, 'Food', { limitMinor: 100000, limitCurrency: 'AZN' });
    await spend(ctx, account, food, '10.00', '2026-12-02');
    await ctx.deps.db.update(accounts).set({ archived: true }).where(eq(accounts.id, account));
    expect((await board(ctx, 'AZN')).limits[0].spentMinor).toBe(1000);
  });

  it('gives a negative remaining amount over the limit and carries it into left to spend', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx);
    const food = await createCategory(ctx, 'Food', { limitMinor: 10000, limitCurrency: 'AZN', position: 0 });
    const fun = await createCategory(ctx, 'Fun', { limitMinor: 20000, limitCurrency: 'AZN', position: 1 });
    await spend(ctx, account, food, '125.00', '2026-12-02');
    await spend(ctx, account, fun, '50.00', '2026-12-02');
    const body = await board(ctx, 'AZN');
    expect(body.limits.map((l: { remainingMinor: number; state: string }) => [l.remainingMinor, l.state])).toEqual([
      [-2500, 'over'],
      [15000, 'ok'],
    ]);
    expect(body.leftToSpendMinor).toBe(12500);
  });

  it('keeps left to spend negative when the overspending is larger than the room left', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx);
    const food = await createCategory(ctx, 'Food', { limitMinor: 1000, limitCurrency: 'AZN' });
    await spend(ctx, account, food, '60.00', '2026-12-02');
    expect((await board(ctx, 'AZN')).leftToSpendMinor).toBe(-5000);
  });

  it('counts an unpaid bill against its category limit and lists it as coming up', async () => {
    const ctx = await setup();
    const category = await createCategory(ctx, 'Housing', { limitMinor: 10000, limitCurrency: 'AZN' });
    const billId = await createBill(ctx, category);

    const body = await board(ctx, 'AZN');
    expect(body.limits[0]).toMatchObject({ spentMinor: 0, unpaidBillsMinor: 2500, remainingMinor: 7500 });
    expect(body.leftToSpendMinor).toBe(7500);
    expect(body.comingUp).toEqual([
      expect.objectContaining({ billId, name: 'Internet', dueDate: '2026-12-15', overdue: false, paid: null }),
    ]);
    expect(body.bills).toEqual({ paid: 0, total: 1 });
  });

  it('marks a bill past its due date overdue and keeps it in coming up and in the unpaid amount', async () => {
    const ctx = await setup();
    const category = await createCategory(ctx, 'Housing', { limitMinor: 10000, limitCurrency: 'AZN' });
    await createBill(ctx, category, { schedule: { kind: 'monthly', day: 3 } });
    const body = await board(ctx, 'AZN');
    expect(body.comingUp.map((i: { dueDate: string; overdue: boolean }) => [i.dueDate, i.overdue])).toEqual([
      ['2026-12-03', true],
      ['2027-01-03', false],
    ]);
    expect(body.limits[0].unpaidBillsMinor).toBe(2500);
  });

  it('counts a paid bill once, as spent, and drops it from coming up and the unpaid amount', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx);
    const category = await createCategory(ctx, 'Housing', { limitMinor: 10000, limitCurrency: 'AZN' });
    const paidBill = await createBill(ctx, category, { name: 'Rent', amount: '40.00', schedule: { kind: 'monthly', day: 2 } });
    await createBill(ctx, category, { name: 'Internet', amount: '25.00', schedule: { kind: 'monthly', day: 20 } });
    const pay = await ctx.agent.post(`/api/expenses/bills/${paidBill}/pay`).send({ month: '2026-12', accountId: account, amount: '40.00' });
    expect(pay.status).toBe(201);

    const body = await board(ctx, 'AZN');
    expect(body.limits[0]).toMatchObject({ spentMinor: 4000, unpaidBillsMinor: 2500, remainingMinor: 3500 });
    expect(body.comingUp.map((i: { name: string; dueDate: string }) => [i.name, i.dueDate])).toEqual([
      ['Internet', '2026-12-20'],
      ['Rent', '2027-01-02'],
    ]);
    expect(body.bills).toEqual({ paid: 1, total: 2 });
  });

  it('converts an unpaid bill in another currency at today', async () => {
    const ctx = await setup();
    await addRates(ctx, [
      { date: '2026-12-01', aznPerUnit: 1.7 },
      { date: '2026-12-08', aznPerUnit: 2 },
    ]);
    const category = await createCategory(ctx, 'Subscriptions', { limitMinor: 10000, limitCurrency: 'AZN' });
    await createBill(ctx, category, { name: 'Claude', amount: '10.00', currency: 'USD', schedule: { kind: 'monthly', day: 1 } });
    const body = await board(ctx, 'AZN');
    expect(body.limits[0].unpaidBillsMinor).toBe(2000);
  });

  it('counts the seeded default bills as unpaid until they are paid', async () => {
    const ctx = await setup();
    await addRates(ctx);
    await seedAll();
    const body = await board(ctx);
    expect(body.bills).toEqual({ paid: 0, total: 2 });
    expect(body.comingUp.map((i: { name: string; dueDate: string }) => [i.name, i.dueDate]).sort()).toEqual([
      ['Claude', '2026-12-01'],
      ['Claude', '2027-01-01'],
      ['Spotify', '2026-12-01'],
      ['Spotify', '2027-01-01'],
    ]);
  });

  describe('coming up across the month boundary', () => {
    type Item = { name: string; dueDate: string; overdue: boolean };
    const dates = (items: Item[]) => items.map((i) => [i.name, i.dueDate, i.overdue]);

    it('lists a bill due on the 1st of next month 4 days ahead, without counting it in this month', async () => {
      const ctx = await setup('2026-12-28');
      const category = await createCategory(ctx, 'Subscriptions', { limitMinor: 10000, limitCurrency: 'AZN' });
      await createBill(ctx, category, { name: 'Claude', schedule: { kind: 'monthly', day: 1 } });

      const body = await board(ctx, 'AZN');
      expect(dates(body.comingUp)).toEqual([
        ['Claude', '2026-12-01', true],
        ['Claude', '2027-01-01', false],
      ]);
      expect(body.bills).toEqual({ paid: 0, total: 1 });
      expect(body.limits[0]).toMatchObject({ unpaidBillsMinor: 2500, remainingMinor: 7500 });
      expect(body.leftToSpendMinor).toBe(7500);
    });

    it('shows a bill due next month that is not yet due this month, and keeps it out of the unpaid amount', async () => {
      const ctx = await setup('2026-12-28');
      const category = await createCategory(ctx, 'Subscriptions', { limitMinor: 10000, limitCurrency: 'AZN' });
      await createBill(ctx, category, { name: 'Spotify', schedule: { kind: 'yearly', month: 1, day: 2 } });

      const body = await board(ctx, 'AZN');
      expect(dates(body.comingUp)).toEqual([['Spotify', '2027-01-02', false]]);
      expect(body.bills).toEqual({ paid: 0, total: 0 });
      expect(body.limits[0]).toMatchObject({ unpaidBillsMinor: 0, remainingMinor: 10000 });
    });

    it('shows only the January item when the December one is paid', async () => {
      const ctx = await setup('2026-12-28');
      const account = await createAccount(ctx);
      const category = await createCategory(ctx, 'Subscriptions', { limitMinor: 10000, limitCurrency: 'AZN' });
      const billId = await createBill(ctx, category, { name: 'Claude', schedule: { kind: 'monthly', day: 1 } });
      const pay = await ctx.agent.post(`/api/expenses/bills/${billId}/pay`).send({ month: '2026-12', accountId: account });
      expect(pay.status).toBe(201);

      const body = await board(ctx, 'AZN');
      expect(dates(body.comingUp)).toEqual([['Claude', '2027-01-01', false]]);
      expect(body.bills).toEqual({ paid: 1, total: 1 });
      expect(body.limits[0]).toMatchObject({ spentMinor: 2500, unpaidBillsMinor: 0 });
    });

    it('leaves out a yearly bill due in March when it is December', async () => {
      const ctx = await setup('2026-12-28');
      const category = await createCategory(ctx, 'Subscriptions');
      await createBill(ctx, category, { name: 'Domain', schedule: { kind: 'yearly', month: 3, day: 10 } });
      expect((await board(ctx, 'AZN')).comingUp).toEqual([]);
    });

    it('rolls over from December into the next year and from January into a shorter February', async () => {
      const dec = await setup('2026-12-31');
      const category = await createCategory(dec, 'Subscriptions');
      await createBill(dec, category, { name: 'Claude', schedule: { kind: 'monthly', day: 15 } });
      expect(dates((await board(dec, 'AZN')).comingUp)).toEqual([
        ['Claude', '2026-12-15', true],
        ['Claude', '2027-01-15', false],
      ]);

      await resetDb(dec.deps.db);
      const jan = await setup('2027-01-31');
      const janCategory = await createCategory(jan, 'Subscriptions');
      await createBill(jan, janCategory, { name: 'Claude', schedule: { kind: 'monthly', day: 1 } });
      expect(dates((await board(jan, 'AZN')).comingUp)).toEqual([
        ['Claude', '2027-01-01', true],
        ['Claude', '2027-02-01', false],
      ]);
    });
  });

  it('answers 503 rates_missing when an expense from a USD account needs a rate for an AZN limit', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '0' });
    const food = await createCategory(ctx, 'Food', { limitMinor: 10000, limitCurrency: 'AZN' });
    await spend(ctx, account, food, '10.00', '2026-12-02');
    const res = await ctx.agent.get('/api/board?currency=USD');
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('rates_missing');
  });

  it('answers 503 rates_missing when a USD bill needs a rate for an AZN limit', async () => {
    const ctx = await setup();
    const category = await createCategory(ctx, 'Subscriptions', { limitMinor: 10000, limitCurrency: 'AZN' });
    await createBill(ctx, category, { name: 'Claude', amount: '10.00', currency: 'USD' });
    const res = await ctx.agent.get('/api/board?currency=AZN');
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('rates_missing');
  });

  it('sums net worth over non-archived accounts at today\'s rate and leaves crypto at 0', async () => {
    const ctx = await setup();
    await addRates(ctx);
    await createAccount(ctx, { openingBalance: '170.00' });
    await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '30.00' });
    await createAccount(ctx, { name: 'Cash', type: 'cash', openingBalance: '17.00' });
    expect((await board(ctx, 'USD')).netWorth).toEqual({ totalMinor: 14000, banksMinor: 14000, cryptoMinor: 0, changeMonthMinor: null });
    expect((await board(ctx, 'AZN')).netWorth).toEqual({ totalMinor: 23800, banksMinor: 23800, cryptoMinor: 0, changeMonthMinor: null });
  });

  it('adds the wallets\' visible tokens as crypto, in the display currency, and leaves the banks alone', async () => {
    const ctx = await setup();
    await addRates(ctx);
    await createAccount(ctx, { openingBalance: '170.00' });
    await seedWallet(ctx.deps.db, {
      tokens: [
        { token: 'usdc', symbol: 'USDC', valueUsdMinor: 10000 },
        { token: 'spam', symbol: 'SPAM', valueUsdMinor: null },
      ],
    });
    // Old wallets and their tokens no longer count.
    await seedWallet(ctx.deps.db, {
      label: 'Old',
      family: 'evm',
      address: '0x0000000000000000000000000000000000000001',
      archived: true,
      tokens: [{ token: 'native', symbol: 'ETH', valueUsdMinor: 99999 }],
    });
    expect((await board(ctx, 'AZN')).netWorth).toEqual({ totalMinor: 34000, banksMinor: 17000, cryptoMinor: 17000, changeMonthMinor: null });
    expect((await board(ctx, 'USD')).netWorth).toEqual({ totalMinor: 20000, banksMinor: 10000, cryptoMinor: 10000, changeMonthMinor: null });
  });

  it('does not count a wallet as a bank account: income recorded against it changes nothing', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const walletId = await seedWallet(ctx.deps.db, { tokens: [{ token: 'usdc', symbol: 'USDC', valueUsdMinor: 10000 }] });
    const before = (await board(ctx, 'AZN')).netWorth;
    expect(before).toEqual({ totalMinor: 17000, banksMinor: 0, cryptoMinor: 17000, changeMonthMinor: null });
    const salary = await createCategory(ctx, 'Airdrops', { kind: 'income' });
    const res = await ctx.agent
      .post('/api/money/transactions')
      .send({ accountId: walletId, kind: 'income', amount: '500.00', categoryId: salary, date: '2026-12-02' });
    expect(res.status).toBe(201);
    expect((await board(ctx, 'AZN')).netWorth).toEqual(before);
  });

  it('measures the change since last month against a snapshot that includes crypto', async () => {
    const ctx = await setup();
    await addRates(ctx);
    await seedWallet(ctx.deps.db, { tokens: [{ token: 'usdc', symbol: 'USDC', valueUsdMinor: 15000 }] });
    await ctx.deps.db
      .insert(networthSnapshots)
      .values({ date: '2026-11-30', totalUsdMinor: 10000, banksUsdMinor: 0, cryptoUsdMinor: 10000 });
    expect((await board(ctx, 'USD')).netWorth.changeMonthMinor).toBe(5000);
  });

  it('excludes an archived account from net worth', async () => {
    const ctx = await setup();
    await createAccount(ctx, { openingBalance: '100.00' });
    const old = await createAccount(ctx, { name: 'Old', openingBalance: '900.00' });
    await ctx.deps.db.update(accounts).set({ archived: true }).where(eq(accounts.id, old));
    expect((await board(ctx, 'AZN')).netWorth.totalMinor).toBe(10000);
  });

  it('reflects an expense in the account balance used for net worth', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx, { openingBalance: '100.00' });
    const food = await createCategory(ctx, 'Food');
    await spend(ctx, account, food, '30.00', '2026-12-02');
    expect((await board(ctx, 'AZN')).netWorth.totalMinor).toBe(7000);
  });

  it('answers 503 rates_missing for a USD account shown in AZN when no rates are stored', async () => {
    const ctx = await setup();
    await createAccount(ctx, { name: 'Wise', currency: 'USD', openingBalance: '10.00' });
    const res = await ctx.agent.get('/api/board?currency=AZN');
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('rates_missing');
  });

  it('shows an AZN account in AZN without any stored rate', async () => {
    const ctx = await setup();
    await createAccount(ctx, { openingBalance: '10.00' });
    expect((await board(ctx, 'AZN')).netWorth.totalMinor).toBe(1000);
  });

  describe('changeMonthMinor', () => {
    async function snapshot(ctx: Ctx, date: string, totalUsdMinor: number) {
      await ctx.deps.db.insert(networthSnapshots).values({ date, totalUsdMinor, banksUsdMinor: totalUsdMinor, cryptoUsdMinor: 0 });
    }

    it('is null without a snapshot', async () => {
      const ctx = await setup();
      await createAccount(ctx);
      expect((await board(ctx, 'AZN')).netWorth.changeMonthMinor).toBeNull();
    });

    it('is null when the only snapshots are outside the previous month', async () => {
      const ctx = await setup();
      await createAccount(ctx);
      await snapshot(ctx, '2026-10-31', 1000);
      await snapshot(ctx, '2026-12-01', 1000);
      expect((await board(ctx, 'AZN')).netWorth.changeMonthMinor).toBeNull();
    });

    it('uses the latest snapshot of the previous month when the last day was missed', async () => {
      const ctx = await setup();
      await addRates(ctx);
      await createAccount(ctx, { openingBalance: '340.00' });
      await snapshot(ctx, '2026-11-28', 15000);
      expect((await board(ctx, 'USD')).netWorth.changeMonthMinor).toBe(5000);
    });

    it('prefers the later of two snapshots in the previous month', async () => {
      const ctx = await setup();
      await addRates(ctx);
      await createAccount(ctx, { openingBalance: '340.00' });
      await snapshot(ctx, '2026-11-28', 15000);
      await snapshot(ctx, '2026-11-30', 18000);
      expect((await board(ctx, 'USD')).netWorth.changeMonthMinor).toBe(2000);
    });

    it('does not use a snapshot of an earlier month when the previous month has none', async () => {
      const ctx = await setup();
      await addRates(ctx);
      await createAccount(ctx, { openingBalance: '340.00' });
      await snapshot(ctx, '2026-10-31', 15000);
      expect((await board(ctx, 'USD')).netWorth.changeMonthMinor).toBeNull();
    });

    it('never uses a snapshot of the current month, even next to an older one', async () => {
      const ctx = await setup();
      await addRates(ctx);
      await createAccount(ctx, { openingBalance: '340.00' });
      await snapshot(ctx, '2026-11-20', 15000);
      await snapshot(ctx, '2026-12-01', 19000);
      expect((await board(ctx, 'USD')).netWorth.changeMonthMinor).toBe(5000);
    });

    it('converts an earlier snapshot of the previous month at its own date', async () => {
      const ctx = await setup();
      await addRates(ctx, [
        { date: '2026-11-28', aznPerUnit: 1.6 },
        { date: '2026-11-30', aznPerUnit: 1.65 },
        { date: '2026-12-01', aznPerUnit: 1.7 },
      ]);
      await createAccount(ctx, { openingBalance: '340.00' });
      await snapshot(ctx, '2026-11-28', 10000);
      expect((await board(ctx, 'AZN')).netWorth.changeMonthMinor).toBe(34000 - 16000);
    });

    it('is the current total minus the 2026-11-30 snapshot, in USD', async () => {
      const ctx = await setup();
      await addRates(ctx);
      await createAccount(ctx, { openingBalance: '340.00' });
      await snapshot(ctx, '2026-11-30', 15000);
      const { netWorth } = await board(ctx, 'USD');
      expect([netWorth.totalMinor, netWorth.changeMonthMinor]).toEqual([20000, 5000]);
    });

    it('can be negative', async () => {
      const ctx = await setup();
      await addRates(ctx);
      await createAccount(ctx, { openingBalance: '170.00' });
      await snapshot(ctx, '2026-11-30', 25000);
      expect((await board(ctx, 'USD')).netWorth.changeMonthMinor).toBe(-15000);
    });

    it('converts the snapshot at its own date when the display currency is AZN', async () => {
      const ctx = await setup();
      await addRates(ctx, [
        { date: '2026-11-30', aznPerUnit: 1.6 },
        { date: '2026-12-01', aznPerUnit: 1.7 },
      ]);
      await createAccount(ctx, { openingBalance: '340.00' });
      await snapshot(ctx, '2026-11-30', 10000);
      // 10000 USD cents at 1.6 is 16000 AZN qəpik, not 17000.
      expect((await board(ctx, 'AZN')).netWorth.changeMonthMinor).toBe(34000 - 16000);
    });

    it('looks at the last day of the previous year in January', async () => {
      const ctx = await setup('2027-01-10');
      await createAccount(ctx, { openingBalance: '100.00' });
      await snapshot(ctx, '2026-12-31', 4000);
      await addRates(ctx);
      expect((await board(ctx, 'AZN')).netWorth.changeMonthMinor).toBe(10000 - 6800);
    });
  });
});
