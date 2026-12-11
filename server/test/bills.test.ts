import { randomUUID } from 'node:crypto';
import type { BillCreate, BillDetailView, BillView } from '@board/shared';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { fixedClock } from '../src/clock';
import { accounts, bills, categories, fxRates, transactions } from '../src/db/schema';
import { addAccount, addBill, billBody, categoryId } from './expenses-helpers';
import { loggedInAgent, resetDb, seedAll, TEST_TODAY, testDeps, testModules } from './helpers';
import { seedWallet } from './wallet-fixtures';

const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const MONTH = '2026-12';

async function setup(today?: string) {
  const deps = await testDeps(today ? { clock: fixedClock(today) } : {});
  const app = createApp(deps, testModules());
  return { deps, app, agent: await loggedInAgent(app) };
}

type Ctx = Awaited<ReturnType<typeof setup>>;
type Agent = Ctx['agent'];

async function createAccount(agent: Agent, body: Record<string, unknown> = {}): Promise<{ id: string }> {
  const res = await agent
    .post('/api/money/accounts')
    .send({ name: 'Kapital AZN', type: 'bank', currency: 'AZN', openingBalance: '1500.00', ...body });
  expect(res.status).toBe(201);
  return res.body;
}

async function billId(ctx: Ctx, name: string): Promise<string> {
  const [row] = await ctx.deps.db.select().from(bills).where(eq(bills.name, name));
  return row!.id;
}

async function addRates(ctx: Ctx): Promise<void> {
  await ctx.deps.db.insert(fxRates).values([{ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 }]);
}

async function archive(ctx: Ctx, accountId: string): Promise<void> {
  await ctx.deps.db.update(accounts).set({ archived: true }).where(eq(accounts.id, accountId));
}

const monthly = (day: number) => ({ kind: 'monthly', day }) as const;
const yearly = (month: number, day: number) => ({ kind: 'yearly', month, day }) as const;

async function postBill(ctx: Ctx, body: Record<string, unknown> = {}) {
  return ctx.agent.post('/api/expenses/bills').send({
    ...billBody(await categoryId(ctx.deps.db, 'Housing & utilities'), {
      name: 'Internet',
      amount: '25.00',
      schedule: monthly(15),
    }),
    ...body,
  });
}

/** Creates a bill through the API and returns its id: Internet on the 15th unless `overrides` say otherwise. */
async function newBill(ctx: Ctx, overrides: Partial<BillCreate> = {}): Promise<string> {
  const category = await categoryId(ctx.deps.db, 'Housing & utilities');
  const bill = await addBill(
    ctx.agent,
    billBody(category, { name: 'Rent', amount: '25.00', schedule: monthly(15), ...overrides }),
  );
  return bill.id;
}

async function checklist(ctx: Ctx, month = MONTH) {
  const res = await ctx.agent.get(`/api/expenses/bills/checklist?month=${month}`);
  expect(res.status).toBe(200);
  return res.body as Array<Record<string, unknown> & { name: string; dueDate: string; paid: unknown }>;
}

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
  await seedAll();
});

describe('the default bills', () => {
  it('seeds Claude and Spotify once, in Subscriptions, with no account', async () => {
    const ctx = await setup();
    await seedAll();
    const rows = await ctx.deps.db.select().from(bills).orderBy(bills.name);
    const subscriptions = await categoryId(ctx.deps.db, 'Subscriptions');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      name: 'Claude',
      amountMinor: 10000,
      currency: 'USD',
      cadence: 'monthly',
      dueDay: 1,
      dueMonth: null,
      categoryId: subscriptions,
      accountId: null,
      activeFrom: '2026-12-01',
      archivedAt: null,
    });
    expect(rows[1]).toMatchObject({ name: 'Spotify', amountMinor: 750, currency: 'USD', dueDay: 1, categoryId: subscriptions });
  });

  it('keeps a seeded bill the owner edited instead of recreating it', async () => {
    const ctx = await setup();
    await ctx.deps.db.update(bills).set({ amountMinor: 12000 }).where(eq(bills.name, 'Claude'));
    await seedAll();
    const rows = await ctx.deps.db.select().from(bills).where(eq(bills.name, 'Claude'));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.amountMinor).toBe(12000);
  });
});

describe('the default bills after a rename or a delete', () => {
  it('does not bring a renamed default bill back', async () => {
    const ctx = await setup();
    await ctx.deps.db.update(bills).set({ name: 'Claude Pro' }).where(eq(bills.name, 'Claude'));
    await seedAll();
    const rows = await ctx.deps.db.select({ name: bills.name }).from(bills).orderBy(bills.name);
    expect(rows.map((r) => r.name)).toEqual(['Claude Pro', 'Spotify']);
  });

  it('does not bring a deleted default bill back', async () => {
    const ctx = await setup();
    await ctx.deps.db.delete(bills).where(eq(bills.name, 'Spotify'));
    await seedAll();
    const rows = await ctx.deps.db.select({ name: bills.name }).from(bills);
    expect(rows.map((r) => r.name)).toEqual(['Claude']);
  });

  it('does not seed bills into a database that already has categories', async () => {
    const { db } = await testDeps();
    await resetDb(db);
    await db.insert(categories).values({ name: 'Mine', kind: 'expense' });
    await seedAll();
    expect(await db.select().from(bills)).toEqual([]);
  });
});

describe('GET /api/expenses/bills/checklist', () => {
  it('lists the seeded Claude and Spotify unpaid', async () => {
    const ctx = await setup();
    const items = await checklist(ctx);
    expect(items.map((item) => item.name)).toEqual(['Claude', 'Spotify']);
    expect(items[0]).toEqual({
      billId: await billId(ctx, 'Claude'),
      name: 'Claude',
      amountMinor: 10000,
      currency: 'USD',
      categoryId: await categoryId(ctx.deps.db, 'Subscriptions'),
      accountId: null,
      dueDate: '2026-12-01',
      paid: null,
    });
  });

  it('sorts by due date', async () => {
    const ctx = await setup();
    await newBill(ctx, { name: 'Rent', schedule: monthly(20) });
    await newBill(ctx, { name: 'Phone', schedule: monthly(5) });
    const items = await checklist(ctx);
    expect(items.map((item) => item.dueDate)).toEqual(['2026-12-01', '2026-12-01', '2026-12-05', '2026-12-20']);
  });

  it('leaves out bills that are off, archived or not started yet', async () => {
    const ctx = await setup();
    await ctx.deps.db.update(bills).set({ activeFrom: null }).where(eq(bills.name, 'Spotify'));
    await newBill(ctx, { name: 'Gym' });
    await ctx.deps.db.update(bills).set({ archivedAt: new Date() }).where(eq(bills.name, 'Gym'));
    const later = await newBill(ctx, { name: 'Phone' });
    await ctx.agent.patch(`/api/expenses/bills/${later}`).send({ on: false }).expect(200);
    await ctx.agent.patch(`/api/expenses/bills/${later}`).send({ on: true }).expect(200);
    expect((await checklist(ctx)).map((item) => item.name)).toEqual(['Claude']);
    expect((await checklist(ctx, '2027-01')).map((item) => item.name)).toEqual(['Claude', 'Phone']);
  });

  it('lists a yearly bill only in its own month', async () => {
    const ctx = await setup();
    await newBill(ctx, { name: 'Domain', schedule: yearly(3, 10) });
    expect((await checklist(ctx, '2026-12')).map((item) => item.name)).toEqual(['Claude', 'Spotify']);
    expect((await checklist(ctx, '2027-03')).map((item) => item.name)).toEqual(['Claude', 'Spotify', 'Domain']);
  });

  it.each([
    ['2027-04', '2027-04-30'],
    ['2027-02', '2027-02-28'],
    ['2028-02', '2028-02-29'],
    ['2026-12', '2026-12-31'],
  ])('puts a bill due on the 31st on the right day of %s', async (month, dueDate) => {
    const ctx = await setup();
    await newBill(ctx, { name: 'Loan', schedule: monthly(31) });
    const loan = (await checklist(ctx, month)).find((item) => item.name === 'Loan');
    expect(loan?.dueDate).toBe(dueDate);
  });

  it('answers 401 without a session', async () => {
    const ctx = await setup();
    const res = await request(ctx.app).get('/api/expenses/bills/checklist?month=2026-12');
    expect(res.status).toBe(401);
  });

  it.each([
    ['missing', ''],
    ['malformed', '?month=2026-13'],
    ['a date', '?month=2026-12-01'],
  ])('answers 400 when the month is %s', async (_name, query) => {
    const ctx = await setup();
    const res = await ctx.agent.get(`/api/expenses/bills/checklist${query}`);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });
});

describe('POST /api/expenses/bills/:id/pay', () => {
  it('pays a USD bill from an AZN account at the rate book rate and shows it paid', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const account = await createAccount(ctx.agent);
    const claude = await billId(ctx, 'Claude');
    const res = await ctx.agent.post(`/api/expenses/bills/${claude}/pay`).send({ month: MONTH, accountId: account.id });
    expect(res.status).toBe(201);
    const [row] = await ctx.deps.db.select().from(transactions);
    expect(row).toMatchObject({
      accountId: account.id,
      kind: 'expense',
      amountMinor: -17000,
      originalAmountMinor: 10000,
      originalCurrency: 'USD',
      categoryId: await categoryId(ctx.deps.db, 'Subscriptions'),
      billId: claude,
      billMonth: MONTH,
      date: '2026-12-01',
      note: 'Claude',
    });
    expect(res.body).toEqual({
      billId: claude,
      name: 'Claude',
      amountMinor: 10000,
      currency: 'USD',
      categoryId: await categoryId(ctx.deps.db, 'Subscriptions'),
      accountId: null,
      dueDate: '2026-12-01',
      paid: { transactionId: row!.id, accountId: account.id, amountMinor: -17000, currency: 'AZN', date: '2026-12-01' },
    });
    const items = await checklist(ctx);
    expect(items.find((item) => item.name === 'Claude')?.paid).toEqual(res.body.paid);
    expect(items.find((item) => item.name === 'Spotify')?.paid).toBeNull();
  });

  it('records no original amount when the account has the bill currency', async () => {
    const ctx = await setup();
    const usd = await createAccount(ctx.agent, { name: 'USD', currency: 'USD', openingBalance: '500.00' });
    const claude = await billId(ctx, 'Claude');
    const res = await ctx.agent.post(`/api/expenses/bills/${claude}/pay`).send({ month: MONTH, accountId: usd.id });
    expect(res.status).toBe(201);
    const [row] = await ctx.deps.db.select().from(transactions);
    expect(row).toMatchObject({ amountMinor: -10000, originalAmountMinor: null, originalCurrency: null });
  });

  it('uses an explicit amount in the account currency instead of converting', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const claude = await billId(ctx, 'Claude');
    const res = await ctx.agent
      .post(`/api/expenses/bills/${claude}/pay`)
      .send({ month: MONTH, accountId: account.id, amount: '171.25' });
    expect(res.status).toBe(201);
    const [row] = await ctx.deps.db.select().from(transactions);
    expect(row).toMatchObject({ amountMinor: -17125, originalAmountMinor: 10000, originalCurrency: 'USD' });
  });

  it('answers 503 rates_missing when a conversion is needed and no rates exist', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const claude = await billId(ctx, 'Claude');
    const res = await ctx.agent.post(`/api/expenses/bills/${claude}/pay`).send({ month: MONTH, accountId: account.id });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('rates_missing');
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });

  it('answers 409 already_paid when the month was paid already and inserts nothing more', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const account = await createAccount(ctx.agent);
    const claude = await billId(ctx, 'Claude');
    await ctx.agent.post(`/api/expenses/bills/${claude}/pay`).send({ month: MONTH, accountId: account.id }).expect(201);
    const again = await ctx.agent.post(`/api/expenses/bills/${claude}/pay`).send({ month: MONTH, accountId: account.id });
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('already_paid');
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(1);
  });

  it('creates exactly one expense when two payments race', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const rent = await newBill(ctx, { name: 'Rent' });
    const send = () => ctx.agent.post(`/api/expenses/bills/${rent}/pay`).send({ month: MONTH, accountId: account.id });
    const statuses = (await Promise.all([send(), send()])).map((res) => res.status).sort();
    expect(statuses).toEqual([201, 409]);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(1);
  });

  it('can pay the same bill in another month', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const rent = await newBill(ctx, { name: 'Rent' });
    await ctx.agent.post(`/api/expenses/bills/${rent}/pay`).send({ month: MONTH, accountId: account.id }).expect(201);
    await ctx.agent.post(`/api/expenses/bills/${rent}/pay`).send({ month: '2027-01', accountId: account.id }).expect(201);
  });

  it('answers 400 not_due_this_month for a yearly bill outside its month', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const domain = await newBill(ctx, { name: 'Domain', schedule: yearly(3, 10) });
    const res = await ctx.agent.post(`/api/expenses/bills/${domain}/pay`).send({ month: MONTH, accountId: account.id });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('not_due_this_month');
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });

  it('pays a yearly bill in its own month', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const domain = await newBill(ctx, { name: 'Domain', schedule: yearly(3, 10) });
    const res = await ctx.agent
      .post(`/api/expenses/bills/${domain}/pay`)
      .send({ month: '2027-03', accountId: account.id, date: '2027-03-10' });
    expect(res.status).toBe(201);
    expect(res.body.dueDate).toBe('2027-03-10');
  });

  it('dates a bill due on the 15th and paid on the 8th on the 8th', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const rent = await newBill(ctx, { name: 'Rent', schedule: monthly(15) });
    const res = await ctx.agent.post(`/api/expenses/bills/${rent}/pay`).send({ month: MONTH, accountId: account.id });
    expect(res.status).toBe(201);
    expect(res.body.paid.date).toBe(TEST_TODAY);
  });

  it('dates a bill due on the 1st and paid on the 8th on the 1st', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const rent = await newBill(ctx, { name: 'Rent', schedule: monthly(1) });
    const res = await ctx.agent.post(`/api/expenses/bills/${rent}/pay`).send({ month: MONTH, accountId: account.id });
    expect(res.status).toBe(201);
    expect(res.body.paid.date).toBe('2026-12-01');
  });

  it('uses the date in the body when one is given', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const rent = await newBill(ctx, { name: 'Rent', schedule: monthly(15) });
    const res = await ctx.agent
      .post(`/api/expenses/bills/${rent}/pay`)
      .send({ month: MONTH, accountId: account.id, date: '2026-12-03' });
    expect(res.body.paid.date).toBe('2026-12-03');
  });

  it('converts at the rate on the payment date', async () => {
    const ctx = await setup();
    await ctx.deps.db.insert(fxRates).values([
      { date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 },
      { date: '2026-12-05', code: 'USD', aznPerUnit: 1.8 },
    ]);
    const account = await createAccount(ctx.agent);
    const claude = await billId(ctx, 'Claude');
    const res = await ctx.agent
      .post(`/api/expenses/bills/${claude}/pay`)
      .send({ month: MONTH, accountId: account.id, date: '2026-12-06' });
    expect(res.body.paid.amountMinor).toBe(-18000);
  });

  it('answers 409 account_archived and inserts nothing when the account is archived', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const account = await createAccount(ctx.agent);
    await archive(ctx, account.id);
    const claude = await billId(ctx, 'Claude');
    const res = await ctx.agent.post(`/api/expenses/bills/${claude}/pay`).send({ month: MONTH, accountId: account.id });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('account_archived');
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });

  it('answers 404 for an unknown account', async () => {
    const ctx = await setup();
    const claude = await billId(ctx, 'Claude');
    const res = await ctx.agent.post(`/api/expenses/bills/${claude}/pay`).send({ month: MONTH, accountId: MISSING_ID });
    expect(res.status).toBe(404);
  });

  it('answers 404 for an unknown bill', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const res = await ctx.agent.post(`/api/expenses/bills/${MISSING_ID}/pay`).send({ month: MONTH, accountId: account.id });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('not_found');
  });

  it('answers 401 without a session', async () => {
    const ctx = await setup();
    const res = await request(ctx.app).post(`/api/expenses/bills/${MISSING_ID}/pay`).send({});
    expect(res.status).toBe(401);
  });

  it.each([
    ['a missing month', { accountId: randomUUID() }],
    ['a bad month', { month: '2026-13', accountId: randomUUID() }],
    ['a missing account', { month: MONTH }],
    ['a zero amount', { month: MONTH, accountId: randomUUID(), amount: '0' }],
    ['three decimals', { month: MONTH, accountId: randomUUID(), amount: '1.005' }],
    ['a bad date', { month: MONTH, accountId: randomUUID(), date: '2026-02-31' }],
  ])('answers 400 for %s', async (_name, body) => {
    const ctx = await setup();
    const claude = await billId(ctx, 'Claude');
    const res = await ctx.agent.post(`/api/expenses/bills/${claude}/pay`).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });

  it('answers 400 for an id that is not a uuid', async () => {
    const ctx = await setup();
    const res = await ctx.agent.post('/api/expenses/bills/nope/pay').send({ month: MONTH, accountId: randomUUID() });
    expect(res.status).toBe(400);
  });

  it('shows the bill as unpaid again once its expense is deleted through the transactions API', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const account = await createAccount(ctx.agent);
    const claude = await billId(ctx, 'Claude');
    const paid = await ctx.agent.post(`/api/expenses/bills/${claude}/pay`).send({ month: MONTH, accountId: account.id });
    await ctx.agent.delete(`/api/money/transactions/${paid.body.paid.transactionId}`).expect(204);
    expect((await checklist(ctx)).find((item) => item.name === 'Claude')?.paid).toBeNull();
    await ctx.agent.post(`/api/expenses/bills/${claude}/pay`).send({ month: MONTH, accountId: account.id }).expect(201);
  });
});

describe('DELETE /api/expenses/bills/:id/pay', () => {
  it('deletes the expense and shows the bill unpaid', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const account = await createAccount(ctx.agent);
    const claude = await billId(ctx, 'Claude');
    await ctx.agent.post(`/api/expenses/bills/${claude}/pay`).send({ month: MONTH, accountId: account.id }).expect(201);
    const res = await ctx.agent.delete(`/api/expenses/bills/${claude}/pay?month=${MONTH}`);
    expect(res.status).toBe(204);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
    expect((await checklist(ctx)).find((item) => item.name === 'Claude')?.paid).toBeNull();
  });

  it('only removes the payment of the month asked for', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const rent = await newBill(ctx, { name: 'Rent' });
    await ctx.agent.post(`/api/expenses/bills/${rent}/pay`).send({ month: MONTH, accountId: account.id }).expect(201);
    await ctx.agent.post(`/api/expenses/bills/${rent}/pay`).send({ month: '2027-01', accountId: account.id }).expect(201);
    await ctx.agent.delete(`/api/expenses/bills/${rent}/pay?month=${MONTH}`).expect(204);
    const left = await ctx.deps.db.select().from(transactions).where(eq(transactions.billId, rent));
    expect(left.map((row) => row.billMonth)).toEqual(['2027-01']);
  });

  it('answers 404 not_paid when the month was not paid', async () => {
    const ctx = await setup();
    const claude = await billId(ctx, 'Claude');
    const res = await ctx.agent.delete(`/api/expenses/bills/${claude}/pay?month=${MONTH}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('not_paid');
  });

  it('answers 404 for an unknown bill', async () => {
    const ctx = await setup();
    const res = await ctx.agent.delete(`/api/expenses/bills/${MISSING_ID}/pay?month=${MONTH}`);
    expect(res.status).toBe(404);
  });

  it('answers 401 without a session', async () => {
    const ctx = await setup();
    const res = await request(ctx.app).delete(`/api/expenses/bills/${MISSING_ID}/pay?month=${MONTH}`);
    expect(res.status).toBe(401);
  });

  it.each([
    ['missing', ''],
    ['malformed', '?month=December'],
  ])('answers 400 when the month is %s', async (_name, query) => {
    const ctx = await setup();
    const claude = await billId(ctx, 'Claude');
    const res = await ctx.agent.delete(`/api/expenses/bills/${claude}/pay${query}`);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });
});

describe('GET /api/expenses/bills', () => {
  it('lists bills that are on first, then those that are off, each by name, with every field', async () => {
    const ctx = await setup();
    await ctx.deps.db.update(bills).set({ activeFrom: null }).where(eq(bills.name, 'Claude'));
    await newBill(ctx, { name: 'Zoo' });
    const res = await ctx.agent.get('/api/expenses/bills');
    expect(res.status).toBe(200);
    expect(res.body.map((bill: { name: string }) => bill.name)).toEqual(['Spotify', 'Zoo', 'Claude']);
    expect(res.body[0]).toEqual({
      id: await billId(ctx, 'Spotify'),
      name: 'Spotify',
      amountMinor: 750,
      currency: 'USD',
      categoryId: await categoryId(ctx.deps.db, 'Subscriptions'),
      accountId: null,
      schedule: { kind: 'monthly', day: 1 },
      on: true,
      activeFrom: '2026-12-01',
      archived: false,
    });
    expect(res.body[2]).toMatchObject({ on: false, activeFrom: null });
  });

  it('breaks a tie of names by id', async () => {
    const ctx = await setup();
    const ids = [await newBill(ctx, { name: 'Twin' }), await newBill(ctx, { name: 'Twin' })];
    const res = await ctx.agent.get('/api/expenses/bills');
    expect(res.body.filter((bill: BillView) => bill.name === 'Twin').map((bill: BillView) => bill.id)).toEqual(
      ids.sort(),
    );
  });

  it('answers 401 without a session', async () => {
    const ctx = await setup();
    expect((await request(ctx.app).get('/api/expenses/bills')).status).toBe(401);
  });

  it.each([['all=0'], ['all=yes']])('answers 400 for ?%s', async (query) => {
    const ctx = await setup();
    const res = await ctx.agent.get(`/api/expenses/bills?${query}`);
    expect([res.status, res.body.error]).toEqual([400, 'validation']);
  });
});

describe('GET /api/expenses/bills/:id', () => {
  it('shows a bill with every month it was paid, newest first', async () => {
    const ctx = await setup();
    const account = await addAccount(ctx.agent, 'USD');
    const claude = await billId(ctx, 'Claude');
    for (const month of ['2026-11', '2026-12']) {
      await ctx.agent
        .post(`/api/expenses/bills/${claude}/pay`)
        .send({ month, accountId: account.id, date: `${month}-01` })
        .expect(201);
    }
    const res = await ctx.agent.get(`/api/expenses/bills/${claude}`);
    expect(res.status).toBe(200);
    const detail = res.body as BillDetailView;
    expect(detail).toMatchObject({ id: claude, name: 'Claude', on: true, archived: false });
    expect(detail.payments.map((payment) => payment.month)).toEqual(['2026-12', '2026-11']);
    expect(detail.payments[0]).toEqual({
      transactionId: expect.any(String),
      accountId: account.id,
      amountMinor: -10000,
      currency: 'USD',
      date: '2026-12-01',
      month: '2026-12',
    });
  });

  it('shows no payments for a bill that was never paid, and an archived bill too', async () => {
    const ctx = await setup();
    const id = await newBill(ctx);
    await ctx.agent.patch(`/api/expenses/bills/${id}`).send({ archived: true }).expect(200);
    const res = await ctx.agent.get(`/api/expenses/bills/${id}`);
    expect(res.body).toMatchObject({ id, archived: true, payments: [] });
  });

  it('answers 404 for an unknown bill and 400 for a malformed id', async () => {
    const ctx = await setup();
    const missing = await ctx.agent.get(`/api/expenses/bills/${MISSING_ID}`);
    expect([missing.status, missing.body.error]).toEqual([404, 'not_found']);
    const malformed = await ctx.agent.get('/api/expenses/bills/nope');
    expect([malformed.status, malformed.body.error]).toEqual([400, 'validation']);
  });

  it('answers 401 without a session', async () => {
    const ctx = await setup();
    expect((await request(ctx.app).get(`/api/expenses/bills/${MISSING_ID}`)).status).toBe(401);
  });
});

describe('POST /api/expenses/bills', () => {
  it('creates a bill that is on from this month, with its schedule', async () => {
    const ctx = await setup();
    const body = billBody(await categoryId(ctx.deps.db, 'Housing & utilities'));
    const res = await ctx.agent.post('/api/expenses/bills').send(body);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      name: 'Rent',
      amountMinor: 80000,
      currency: 'AZN',
      categoryId: body.categoryId,
      accountId: null,
      schedule: { kind: 'monthly', day: 1 },
      on: true,
      activeFrom: '2026-12-01',
      archived: false,
    });
  });

  it('creates a bill with a default account', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const res = await postBill(ctx, { accountId: account.id });
    expect(res.status).toBe(201);
    expect(res.body.accountId).toBe(account.id);
  });

  it('accepts a yearly schedule and refuses a bad one', async () => {
    const ctx = await setup();
    const yearlyBill = await postBill(ctx, { name: 'Domain', schedule: yearly(3, 15) });
    expect(yearlyBill.status).toBe(201);
    expect(yearlyBill.body.schedule).toEqual({ kind: 'yearly', month: 3, day: 15 });

    for (const extra of [
      { schedule: { kind: 'monthly', day: 32 } },
      { schedule: { kind: 'yearly', day: 1 } },
      { schedule: { kind: 'monthly', day: 1, month: 3 } },
      { cadence: 'monthly', dueDay: 1, schedule: undefined },
      { cadence: 'monthly' },
      { colour: 'red' },
    ]) {
      const res = await postBill(ctx, extra);
      expect([res.status, res.body.error], JSON.stringify(extra)).toEqual([400, 'validation']);
    }
    expect(await ctx.deps.db.select().from(bills).where(eq(bills.name, 'Internet'))).toEqual([]);
  });

  it('answers 400 category_kind_mismatch for an income category', async () => {
    const ctx = await setup();
    const res = await postBill(ctx, { categoryId: await categoryId(ctx.deps.db, 'Salary') });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('category_kind_mismatch');
  });

  it('answers 400 unknown_category for a category that does not exist', async () => {
    const ctx = await setup();
    const res = await postBill(ctx, { categoryId: MISSING_ID });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('unknown_category');
  });

  it('answers 404 for an account that does not exist', async () => {
    const ctx = await setup();
    const res = await postBill(ctx, { accountId: MISSING_ID });
    expect(res.status).toBe(404);
  });

  it('answers 409 account_archived for an archived account', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    await archive(ctx, account.id);
    const res = await postBill(ctx, { accountId: account.id });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('account_archived');
  });

  it('answers 401 without a session', async () => {
    const ctx = await setup();
    expect((await request(ctx.app).post('/api/expenses/bills').send({})).status).toBe(401);
  });

  it.each([
    ['an empty name', { name: ' ' }],
    ['a name over 60 characters', { name: 'x'.repeat(61) }],
    ['a zero amount', { amount: '0' }],
    ['three decimals', { amount: '1.005' }],
    ['an unsupported currency', { currency: 'JPY' }],
    ['a day of 0', { schedule: monthly(0) }],
    ['a month of 13', { schedule: yearly(13, 1) }],
    ['a category that is not a uuid', { categoryId: 'nope' }],
    ['an id that is not a uuid', { id: 'nope' }],
  ])('answers 400 for %s', async (_name, extra) => {
    const ctx = await setup();
    const res = await postBill(ctx, extra);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });
});

describe('POST /api/expenses/bills with a client id', () => {
  const count = async (ctx: Ctx) => (await ctx.deps.db.select().from(bills)).length;

  it('creates once and answers the stored bill again with 200 when the same id and body come twice', async () => {
    const ctx = await setup();
    const body = { id: randomUUID() };
    const first = await postBill(ctx, body);
    const second = await postBill(ctx, body);
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(first.body.id).toBe(body.id);
    expect(second.body).toEqual(first.body);
    expect(await count(ctx)).toBe(3);
  });

  it('answers the stored bill again after it was archived', async () => {
    const ctx = await setup();
    const body = { id: randomUUID() };
    await postBill(ctx, body);
    await ctx.agent.patch(`/api/expenses/bills/${body.id}`).send({ archived: true }).expect(200);
    const again = await postBill(ctx, body);
    expect([again.status, again.body]).toMatchObject([200, { id: body.id, archived: true }]);
  });

  it('creates one bill when the same id is posted twice at the same time', async () => {
    const ctx = await setup();
    const body = { id: randomUUID() };
    const [a, b] = await Promise.all([postBill(ctx, body), postBill(ctx, body)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(b.body).toEqual(a.body);
    expect(await count(ctx)).toBe(3);
  });

  it.each([
    ['another name', { name: 'Water' }],
    ['another amount', { amount: '26.00' }],
    ['another currency', { currency: 'USD' }],
    ['another schedule', { schedule: monthly(16) }],
    ['a default account', { accountId: randomUUID() }],
  ])('answers 409 id_conflict and changes nothing when the same id comes with %s', async (_name, change) => {
    const ctx = await setup();
    const body = { id: randomUUID() };
    const first = await postBill(ctx, body);
    const res = await postBill(ctx, { ...body, ...change });
    expect([res.status, res.body]).toEqual([409, { error: 'id_conflict' }]);
    expect((await ctx.agent.get(`/api/expenses/bills/${body.id}`)).body).toMatchObject(first.body);
    expect(await count(ctx)).toBe(3);
  });

  it('answers 409 id_conflict for an id that belongs to another bill', async () => {
    const ctx = await setup();
    const claude = await billId(ctx, 'Claude');
    const res = await postBill(ctx, { id: claude });
    expect([res.status, res.body]).toEqual([409, { error: 'id_conflict' }]);
  });
});

describe('PATCH /api/expenses/bills/:id', () => {
  it('changes the amount, name and currency', async () => {
    const ctx = await setup();
    const claude = await billId(ctx, 'Claude');
    const res = await ctx.agent
      .patch(`/api/expenses/bills/${claude}`)
      .send({ name: 'Claude Max', amount: '200.00', currency: 'EUR' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: claude, name: 'Claude Max', amountMinor: 20000, currency: 'EUR' });
  });

  it('moves a bill to another account and clears it with null', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const claude = await billId(ctx, 'Claude');
    const set = await ctx.agent.patch(`/api/expenses/bills/${claude}`).send({ accountId: account.id });
    expect(set.body.accountId).toBe(account.id);
    const cleared = await ctx.agent.patch(`/api/expenses/bills/${claude}`).send({ accountId: null });
    expect(cleared.body.accountId).toBeNull();
  });

  it('turns a monthly bill into a yearly one and back', async () => {
    const ctx = await setup();
    const claude = await billId(ctx, 'Claude');
    const yearlyRes = await ctx.agent.patch(`/api/expenses/bills/${claude}`).send({ schedule: yearly(6, 30) });
    expect(yearlyRes.body.schedule).toEqual({ kind: 'yearly', month: 6, day: 30 });
    expect(await ctx.deps.db.select().from(bills).where(eq(bills.id, claude))).toMatchObject([
      { cadence: 'yearly', dueDay: 30, dueMonth: 6 },
    ]);
    const monthlyRes = await ctx.agent.patch(`/api/expenses/bills/${claude}`).send({ schedule: monthly(2) });
    expect(monthlyRes.body.schedule).toEqual({ kind: 'monthly', day: 2 });
    expect(await ctx.deps.db.select().from(bills).where(eq(bills.id, claude))).toMatchObject([
      { cadence: 'monthly', dueDay: 2, dueMonth: null },
    ]);
  });

  it('switches off to activeFrom null and on again from next month, keeping the start when already on', async () => {
    const ctx = await setup();
    const id = await billId(ctx, 'Claude');
    const patch = (body: object) => ctx.agent.patch(`/api/expenses/bills/${id}`).send(body);

    expect((await patch({ on: false })).body).toMatchObject({ on: false, activeFrom: null });
    expect((await patch({ on: true })).body).toMatchObject({ on: true, activeFrom: '2027-01-01' });
    expect((await patch({ on: true })).body).toMatchObject({ on: true, activeFrom: '2027-01-01' });
    expect((await patch({ on: false })).body).toMatchObject({ on: false, activeFrom: null });
    expect((await patch({ on: false })).body).toMatchObject({ on: false, activeFrom: null });

    const eve = await setup('2026-11-30');
    const eveBill = await newBill(eve);
    await eve.agent.patch(`/api/expenses/bills/${eveBill}`).send({ on: false }).expect(200);
    const on = await eve.agent.patch(`/api/expenses/bills/${eveBill}`).send({ on: true });
    expect(on.body.activeFrom).toBe('2026-12-01');
  });

  it('moves the start to next month when the schedule changes, not when the name, amount or account does', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const id = await newBill(ctx);
    const patch = (body: object) => ctx.agent.patch(`/api/expenses/bills/${id}`).send(body);

    expect((await patch({ name: 'Flat', amount: '900.00', accountId: account.id })).body.activeFrom).toBe('2026-12-01');
    expect((await patch({ schedule: monthly(20) })).body.activeFrom).toBe('2027-01-01');

    const fresh = await newBill(ctx, { name: 'Same' });
    const same = await ctx.agent.patch(`/api/expenses/bills/${fresh}`).send({ schedule: monthly(15) });
    expect(same.body.activeFrom).toBe('2026-12-01');
  });

  it('keeps a bill that is off off when its schedule changes', async () => {
    const ctx = await setup();
    const id = await newBill(ctx);
    await ctx.agent.patch(`/api/expenses/bills/${id}`).send({ on: false }).expect(200);
    const res = await ctx.agent.patch(`/api/expenses/bills/${id}`).send({ schedule: yearly(5, 5) });
    expect(res.body).toMatchObject({ on: false, activeFrom: null });
  });

  it('archives keeping the switch, hides it unless all=1, and restores a bill that was on from next month at the earliest', async () => {
    const ctx = await setup();
    const id = await newBill(ctx);
    const off = await newBill(ctx, { name: 'Gym' });
    await ctx.agent.patch(`/api/expenses/bills/${off}`).send({ on: false }).expect(200);

    const archived = await ctx.agent.patch(`/api/expenses/bills/${id}`).send({ archived: true });
    expect(archived.body).toMatchObject({ archived: true, on: true, activeFrom: '2026-12-01' });
    await ctx.agent.patch(`/api/expenses/bills/${off}`).send({ archived: true }).expect(200);

    const names = async (query: string) =>
      ((await ctx.agent.get(`/api/expenses/bills${query}`)).body as BillView[]).map((bill) => bill.name);
    expect(await names('')).toEqual(['Claude', 'Spotify']);
    expect(await names('?all=1')).toEqual(['Claude', 'Rent', 'Spotify', 'Gym']);

    const restored = await ctx.agent.patch(`/api/expenses/bills/${id}`).send({ archived: false });
    expect(restored.body).toMatchObject({ archived: false, on: true, activeFrom: '2027-01-01' });
    const restoredOff = await ctx.agent.patch(`/api/expenses/bills/${off}`).send({ archived: false });
    expect(restoredOff.body).toMatchObject({ archived: false, on: false, activeFrom: null });
  });

  it('keeps a later start when the bill is restored', async () => {
    const ctx = await setup();
    const id = await newBill(ctx);
    await ctx.agent.patch(`/api/expenses/bills/${id}`).send({ on: false }).expect(200);
    await ctx.agent.patch(`/api/expenses/bills/${id}`).send({ on: true }).expect(200);
    await ctx.deps.db.update(bills).set({ activeFrom: '2027-03-01' }).where(eq(bills.id, id));
    await ctx.agent.patch(`/api/expenses/bills/${id}`).send({ archived: true }).expect(200);
    const res = await ctx.agent.patch(`/api/expenses/bills/${id}`).send({ archived: false });
    expect(res.body.activeFrom).toBe('2027-03-01');
  });

  it('refuses changes to an archived bill except restoring it', async () => {
    const ctx = await setup();
    const id = await newBill(ctx);
    await ctx.agent.patch(`/api/expenses/bills/${id}`).send({ archived: true }).expect(200);
    for (const body of [{ name: 'Rent 2' }, { on: false }, { archived: true }, {}]) {
      const res = await ctx.agent.patch(`/api/expenses/bills/${id}`).send(body);
      expect([res.status, res.body.error], JSON.stringify(body)).toEqual([409, 'bill_archived']);
    }
    const restored = await ctx.agent.patch(`/api/expenses/bills/${id}`).send({ archived: false, name: 'Rent 2' });
    expect(restored.status).toBe(200);
    expect(restored.body).toMatchObject({ name: 'Rent 2', archived: false });
  });

  it('answers 400 category_kind_mismatch for an income category', async () => {
    const ctx = await setup();
    const claude = await billId(ctx, 'Claude');
    const res = await ctx.agent
      .patch(`/api/expenses/bills/${claude}`)
      .send({ categoryId: await categoryId(ctx.deps.db, 'Salary') });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('category_kind_mismatch');
  });

  it('answers 400 unknown_category for a category that does not exist', async () => {
    const ctx = await setup();
    const claude = await billId(ctx, 'Claude');
    const res = await ctx.agent.patch(`/api/expenses/bills/${claude}`).send({ categoryId: MISSING_ID });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('unknown_category');
  });

  it('answers 404 for an account that does not exist and 409 for an archived one', async () => {
    const ctx = await setup();
    const claude = await billId(ctx, 'Claude');
    expect((await ctx.agent.patch(`/api/expenses/bills/${claude}`).send({ accountId: MISSING_ID })).status).toBe(404);
    const account = await createAccount(ctx.agent);
    await archive(ctx, account.id);
    const res = await ctx.agent.patch(`/api/expenses/bills/${claude}`).send({ accountId: account.id });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('account_archived');
  });

  it('answers 404 for an unknown bill', async () => {
    const ctx = await setup();
    const res = await ctx.agent.patch(`/api/expenses/bills/${MISSING_ID}`).send({ name: 'Nope' });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('not_found');
  });

  it('answers 401 without a session', async () => {
    const ctx = await setup();
    expect((await request(ctx.app).patch(`/api/expenses/bills/${MISSING_ID}`).send({})).status).toBe(401);
  });

  it.each([
    ['an empty name', { name: '' }],
    ['a negative amount', { amount: '-5.00' }],
    ['a day of 40', { schedule: monthly(40) }],
    ['a switch that is not a boolean', { on: 'yes' }],
    ['the old active flag', { active: false }],
    ['the old cadence keys', { cadence: 'yearly', dueMonth: 3 }],
    ['an archived flag that is not a boolean', { archived: 'yes' }],
  ])('answers 400 for %s', async (_name, body) => {
    const ctx = await setup();
    const claude = await billId(ctx, 'Claude');
    const res = await ctx.agent.patch(`/api/expenses/bills/${claude}`).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });

  it('answers 400 for an id that is not a uuid', async () => {
    const ctx = await setup();
    expect((await ctx.agent.patch('/api/expenses/bills/nope').send({ name: 'x' })).status).toBe(400);
  });
});

describe('bills and wallet accounts', () => {
  const NOT_MANUAL = { error: 'not_a_manual_account', details: 'Pick a bank or cash account.' };

  it('refuses a wallet as the default account of a new or edited bill', async () => {
    const ctx = await setup();
    const walletId = await seedWallet(ctx.deps.db);
    const created = await postBill(ctx, { accountId: walletId });
    expect(created.status).toBe(400);
    expect(created.body).toEqual(NOT_MANUAL);

    const id = await newBill(ctx);
    const patched = await ctx.agent.patch(`/api/expenses/bills/${id}`).send({ accountId: walletId });
    expect(patched.status).toBe(400);
    expect(patched.body).toEqual(NOT_MANUAL);
  });

  it('refuses to pay a bill from a wallet and records no expense', async () => {
    const ctx = await setup();
    const walletId = await seedWallet(ctx.deps.db);
    const id = await newBill(ctx);
    const res = await ctx.agent.post(`/api/expenses/bills/${id}/pay`).send({ accountId: walletId, month: MONTH });
    expect(res.status).toBe(400);
    expect(res.body).toEqual(NOT_MANUAL);
    expect(await ctx.deps.db.select().from(transactions)).toEqual([]);
  });
});
