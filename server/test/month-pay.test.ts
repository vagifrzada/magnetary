import { randomUUID } from 'node:crypto';
import type { BillView, MonthBillView } from '@magnetary/shared';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { fixedClock } from '../src/clock';
import { accounts, bills, fxRates, monthBills, transactions } from '../src/db/schema';
import {
  addAccount,
  addBill,
  billBody,
  categoryId,
  monthOn,
  payRow,
  storedRows,
  seedTestBills,
} from './expenses-helpers';
import { loggedInAgent, resetDb, seedAll, TEST_TODAY, testDeps, testModules, testScope } from './helpers';
import { seedWallet } from './wallet-fixtures';

const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const MONTH = '2026-12';
const DAY = 24 * 60 * 60 * 1000;

async function setup(today = TEST_TODAY) {
  const clock = fixedClock(today);
  const deps = await testDeps({ clock });
  const app = createApp(deps, testModules());
  return { clock, deps, app, agent: await loggedInAgent(app) };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

/** The row of `name` in `month`, read through the API (a preview for a future month). */
async function rowOf(ctx: Ctx, name: string, month = MONTH): Promise<MonthBillView> {
  const row = (await monthOn(ctx.agent, month)).bills.find((bill) => bill.name === name);
  if (!row) throw new Error(`${name} is not in ${month}`);
  return row;
}

/** A bill through the API: Rent on the 15th unless `overrides` say otherwise. */
async function newBill(ctx: Ctx, overrides: Parameters<typeof billBody>[1] = {}): Promise<BillView> {
  const category = await categoryId(ctx.deps.db, 'Housing & utilities');
  return addBill(
    ctx.agent,
    billBody(category, { name: 'Rent', amount: '25.00', schedule: { kind: 'monthly', day: 15 }, ...overrides }),
  );
}

async function addRates(ctx: Ctx): Promise<void> {
  await ctx.deps.db.insert(fxRates).values([{ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 }]);
}

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
  await seedAll();
  await seedTestBills(await testScope());
});

describe('POST /api/expenses/month-bills/:id/pay', () => {
  it('pays a row and records the payment against the row, the bill and the month', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const account = await addAccount(ctx.agent, 'AZN');
    const claude = await rowOf(ctx, 'Claude');
    const res = await payRow(ctx.agent, claude, MONTH, account.id);
    expect(res.status).toBe(201);
    const [row] = await ctx.deps.db.select().from(transactions);
    expect(row).toMatchObject({
      accountId: account.id,
      kind: 'expense',
      amountMinor: -17000,
      originalAmountMinor: 10000,
      originalCurrency: 'USD',
      categoryId: await categoryId(ctx.deps.db, 'Subscriptions'),
      monthBillId: claude.id,
      billId: claude.billId,
      billMonth: MONTH,
      date: TEST_TODAY,
      note: 'Claude',
    });
    expect(res.body).toEqual({
      ...claude,
      paid: { transactionId: row!.id, accountId: account.id, amountMinor: -17000, currency: 'AZN', date: TEST_TODAY },
    });
    const month = await monthOn(ctx.agent, MONTH);
    expect(month.bills.find((bill) => bill.name === 'Claude')?.paid).toEqual(res.body.paid);
    expect(month.bills.find((bill) => bill.name === 'Spotify')?.paid).toBeNull();
  });

  it('records no original amount when the account has the bill currency', async () => {
    const ctx = await setup();
    const usd = await addAccount(ctx.agent, 'USD');
    await payRow(ctx.agent, await rowOf(ctx, 'Claude'), MONTH, usd.id).expect(201);
    const [row] = await ctx.deps.db.select().from(transactions);
    expect(row).toMatchObject({ amountMinor: -10000, originalAmountMinor: null, originalCurrency: null });
  });

  it('uses an explicit amount in the account currency instead of converting', async () => {
    const ctx = await setup();
    const account = await addAccount(ctx.agent, 'AZN');
    await payRow(ctx.agent, await rowOf(ctx, 'Claude'), MONTH, account.id, { amount: '171.25' }).expect(201);
    const [row] = await ctx.deps.db.select().from(transactions);
    expect(row).toMatchObject({ amountMinor: -17125, originalAmountMinor: 10000, originalCurrency: 'USD' });
  });

  it('answers 503 rates_missing when a conversion is needed and no rates exist', async () => {
    const ctx = await setup();
    const account = await addAccount(ctx.agent, 'AZN');
    const res = await payRow(ctx.agent, await rowOf(ctx, 'Claude'), MONTH, account.id);
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('rates_missing');
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });

  describe('the date of a payment', () => {
    it('is today when the bill is paid before its due day', async () => {
      const ctx = await setup();
      const account = await addAccount(ctx.agent, 'AZN');
      await newBill(ctx);
      const rent = await payRow(ctx.agent, await rowOf(ctx, 'Rent'), MONTH, account.id);
      expect(rent.body.paid.date).toBe(TEST_TODAY);
    });

    it('is today, not the due day, when the bill is paid after its due day in its own month', async () => {
      const ctx = await setup();
      const account = await addAccount(ctx.agent, 'AZN');
      const spotify = await payRow(ctx.agent, await rowOf(ctx, 'Spotify'), MONTH, account.id, { amount: '7.50' });
      expect(spotify.body.paid).toMatchObject({ date: TEST_TODAY });
      const [row] = await ctx.deps.db.select().from(transactions);
      expect(row).toMatchObject({ date: TEST_TODAY });
    });

    it('is the due date when the row’s month has already ended', async () => {
      const ctx = await setup();
      const account = await addAccount(ctx.agent, 'AZN');
      await newBill(ctx);
      await monthOn(ctx.agent, MONTH);
      ctx.clock.advance(28 * DAY);
      const rent = await payRow(ctx.agent, await rowOf(ctx, 'Rent'), MONTH, account.id);
      expect(rent.body.paid.date).toBe('2026-12-15');
    });

    it('is the body’s date when one is given, even for a month that has ended', async () => {
      const ctx = await setup();
      const account = await addAccount(ctx.agent, 'AZN');
      await newBill(ctx);
      await monthOn(ctx.agent, MONTH);
      ctx.clock.advance(28 * DAY);
      const rent = await payRow(ctx.agent, await rowOf(ctx, 'Rent'), MONTH, account.id, { date: '2027-01-02' });
      expect(rent.body.paid.date).toBe('2027-01-02');
    });

    it('is today when a future month’s bill is paid early', async () => {
      const ctx = await setup();
      const account = await addAccount(ctx.agent, 'AZN');
      const spotify = await rowOf(ctx, 'Spotify', '2027-01');
      const res = await payRow(ctx.agent, spotify, '2027-01', account.id, { amount: '7.50' });
      expect(res.body.paid.date).toBe(TEST_TODAY);
    });
  });

  it('uses the date in the body when one is given', async () => {
    const ctx = await setup();
    const account = await addAccount(ctx.agent, 'AZN');
    await newBill(ctx);
    const res = await payRow(ctx.agent, await rowOf(ctx, 'Rent'), MONTH, account.id, { date: '2026-12-03' });
    expect(res.body.paid.date).toBe('2026-12-03');
  });

  it('converts at the rate on the payment date', async () => {
    const ctx = await setup();
    await ctx.deps.db.insert(fxRates).values([
      { date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 },
      { date: '2026-12-05', code: 'USD', aznPerUnit: 1.8 },
    ]);
    const account = await addAccount(ctx.agent, 'AZN');
    const res = await payRow(ctx.agent, await rowOf(ctx, 'Claude'), MONTH, account.id, { date: '2026-12-06' });
    expect(res.body.paid.amountMinor).toBe(-18000);
  });

  it('answers 409 account_archived and inserts nothing when the account is archived', async () => {
    const ctx = await setup();
    await addRates(ctx);
    const account = await addAccount(ctx.agent, 'AZN');
    await ctx.deps.db.update(accounts).set({ archived: true }).where(eq(accounts.id, account.id));
    const res = await payRow(ctx.agent, await rowOf(ctx, 'Claude'), MONTH, account.id);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('account_archived');
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });

  it('answers 404 for an unknown account and for an unknown row', async () => {
    const ctx = await setup();
    const account = await addAccount(ctx.agent, 'USD');
    const claude = await rowOf(ctx, 'Claude');
    expect((await payRow(ctx.agent, claude, MONTH, MISSING_ID)).status).toBe(404);
    const unknown = await payRow(ctx.agent, { ...claude, id: MISSING_ID }, MONTH, account.id);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBe('not_found');
  });

  it('refuses to pay from a wallet and records no expense', async () => {
    const ctx = await setup();
    const walletId = await seedWallet(ctx.deps.db);
    const res = await payRow(ctx.agent, await rowOf(ctx, 'Claude'), MONTH, walletId);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'not_a_manual_account', details: 'Pick a bank or cash account.' });
    expect(await ctx.deps.db.select().from(transactions)).toEqual([]);
  });

  it('answers 404 for a dropped row', async () => {
    const ctx = await setup();
    const account = await addAccount(ctx.agent, 'USD');
    const claude = await rowOf(ctx, 'Claude');
    await ctx.deps.db.update(monthBills).set({ droppedAt: new Date() }).where(eq(monthBills.id, claude.id));
    const res = await payRow(ctx.agent, claude, MONTH, account.id);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('not_found');
  });

  it.each([
    ['a missing account', {}],
    ['a month in the body', { accountId: randomUUID(), month: MONTH }],
    ['a zero amount', { accountId: randomUUID(), amount: '0' }],
    ['three decimals', { accountId: randomUUID(), amount: '1.005' }],
    ['a bad date', { accountId: randomUUID(), date: '2026-02-31' }],
  ])('answers 400 for %s', async (_name, body) => {
    const ctx = await setup();
    const claude = await rowOf(ctx, 'Claude');
    const res = await ctx.agent.post(`/api/expenses/month-bills/${claude.id}/pay`).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });

  it('answers 400 for an id that is not a uuid', async () => {
    const ctx = await setup();
    const res = await ctx.agent.post('/api/expenses/month-bills/nope/pay').send({ accountId: randomUUID() });
    expect(res.status).toBe(400);
  });

  it('answers 409 already_paid and inserts nothing more when the row was paid already', async () => {
    const ctx = await setup();
    const usd = await addAccount(ctx.agent, 'USD');
    const claude = await rowOf(ctx, 'Claude');
    await payRow(ctx.agent, claude, MONTH, usd.id).expect(201);
    const again = await payRow(ctx.agent, claude, MONTH, usd.id);
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('already_paid');
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(1);
  });

  it('answers 409 already_paid and creates exactly one expense when two payments race', async () => {
    const ctx = await setup();
    const usd = await addAccount(ctx.agent, 'USD');
    const claude = await rowOf(ctx, 'Claude');
    const statuses = (await Promise.all([1, 2].map(() => payRow(ctx.agent, claude, MONTH, usd.id))))
      .map((res) => res.status)
      .sort();
    expect(statuses).toEqual([201, 409]);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(1);
  });

  it('shows the row unpaid again once its expense is deleted through the transactions API', async () => {
    const ctx = await setup();
    const usd = await addAccount(ctx.agent, 'USD');
    const claude = await rowOf(ctx, 'Claude');
    const paid = await payRow(ctx.agent, claude, MONTH, usd.id);
    await ctx.agent.delete(`/api/money/transactions/${paid.body.paid.transactionId}`).expect(204);
    expect((await rowOf(ctx, 'Claude')).paid).toBeNull();
    await payRow(ctx.agent, claude, MONTH, usd.id).expect(201);
  });

  it('pays a past month’s row', async () => {
    const ctx = await setup();
    const usd = await addAccount(ctx.agent, 'USD');
    await monthOn(ctx.agent, MONTH);
    ctx.clock.advance(28 * DAY);
    const spotify = await rowOf(ctx, 'Spotify');
    expect(await monthOn(ctx.agent, MONTH)).toMatchObject({ state: 'past' });
    const res = await payRow(ctx.agent, spotify, MONTH, usd.id);
    expect(res.status).toBe(201);
    expect(res.body.paid.date).toBe('2026-12-01');
  });
});

describe('POST /api/expenses/months/:month/bills/:billId/pay', () => {
  it('pays a future month’s bill early, storing that month', async () => {
    const ctx = await setup();
    const usd = await addAccount(ctx.agent, 'USD');
    const claude = await rowOf(ctx, 'Claude', '2027-01');
    expect(claude.preview).toBe(true);
    const res = await payRow(ctx.agent, claude, '2027-01', usd.id);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ preview: false, billId: claude.billId, paid: { date: TEST_TODAY } });
    expect(res.body.id).not.toBe(claude.id);

    const stored = await storedRows(ctx.deps.db, '2027-01');
    expect(stored.map((row) => row.name)).toEqual(['Claude', 'Spotify']);
    const [row] = await ctx.deps.db.select().from(transactions);
    expect(row).toMatchObject({ monthBillId: res.body.id, billMonth: '2027-01' });

    // A bill switched on in December starts in January; the month, stored already, gains it when it is read then.
    const category = await categoryId(ctx.deps.db, 'Housing & utilities');
    const gym = await addBill(ctx.agent, billBody(category, { name: 'Gym' }));
    await ctx.agent.patch(`/api/expenses/bills/${gym.id}`).send({ on: false }).expect(200);
    const on = await ctx.agent.patch(`/api/expenses/bills/${gym.id}`).send({ on: true });
    expect(on.body.activeFrom).toBe('2027-01-01');
    ctx.clock.advance(24 * DAY);
    const january = await monthOn(ctx.agent, '2027-01');
    expect(january).toMatchObject({ state: 'current' });
    expect(january.bills.map((bill) => [bill.name, bill.paid !== null])).toEqual([
      ['Claude', true],
      ['Gym', false],
      ['Spotify', false],
    ]);
    expect(await storedRows(ctx.deps.db, '2027-01')).toHaveLength(3);
  });

  it('pays a stored row of the month through the bill too', async () => {
    const ctx = await setup();
    const usd = await addAccount(ctx.agent, 'USD');
    const claude = await rowOf(ctx, 'Claude');
    const res = await ctx.agent
      .post(`/api/expenses/months/${MONTH}/bills/${claude.billId}/pay`)
      .send({ accountId: usd.id });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: claude.id, preview: false });
  });

  it('answers 404 for a bill not due that month, an archived bill’s preview and an unknown bill', async () => {
    const ctx = await setup();
    const usd = await addAccount(ctx.agent, 'USD');
    const category = await categoryId(ctx.deps.db, 'Housing & utilities');
    const domain = await addBill(
      ctx.agent,
      billBody(category, { name: 'Domain', schedule: { kind: 'yearly', month: 3, day: 10 } }),
    );
    const spotify = await rowOf(ctx, 'Spotify', '2027-01');
    await ctx.deps.db.update(bills).set({ archivedAt: new Date() }).where(eq(bills.id, spotify.billId!));
    for (const [month, billId] of [
      ['2026-12', domain.id],
      ['2027-01', spotify.billId],
      ['2027-01', MISSING_ID],
      ['2026-11', domain.id],
    ] as const) {
      const res = await ctx.agent.post(`/api/expenses/months/${month}/bills/${billId}/pay`).send({ accountId: usd.id });
      expect([month, billId, res.status, res.body]).toEqual([month, billId, 404, { error: 'not_found' }]);
    }
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });

  it('answers 400 for a month that is not one and for a bill id that is not a uuid', async () => {
    const ctx = await setup();
    const body = { accountId: randomUUID() };
    expect((await ctx.agent.post(`/api/expenses/months/2026-13/bills/${MISSING_ID}/pay`).send(body)).status).toBe(400);
    expect((await ctx.agent.post('/api/expenses/months/2026-12/bills/nope/pay').send(body)).status).toBe(400);
  });
});

describe('DELETE /api/expenses/month-bills/:id/pay', () => {
  it('unpays a row, deleting the expense and nothing else', async () => {
    const ctx = await setup();
    const usd = await addAccount(ctx.agent, 'USD');
    const claude = await rowOf(ctx, 'Claude');
    const spotify = await rowOf(ctx, 'Spotify');
    await payRow(ctx.agent, claude, MONTH, usd.id).expect(201);
    await payRow(ctx.agent, spotify, MONTH, usd.id).expect(201);
    await ctx.agent.delete(`/api/expenses/month-bills/${claude.id}/pay`).expect(204);
    const left = await ctx.deps.db.select().from(transactions);
    expect(left.map((row) => row.monthBillId)).toEqual([spotify.id]);
    expect((await rowOf(ctx, 'Claude')).paid).toBeNull();
    expect(await storedRows(ctx.deps.db, MONTH)).toHaveLength(2);
  });

  it('answers 404 not_paid when the row was not paid, and 404 for an unknown row', async () => {
    const ctx = await setup();
    const claude = await rowOf(ctx, 'Claude');
    const unpaid = await ctx.agent.delete(`/api/expenses/month-bills/${claude.id}/pay`);
    expect([unpaid.status, unpaid.body]).toEqual([404, { error: 'not_paid' }]);
    const unknown = await ctx.agent.delete(`/api/expenses/month-bills/${MISSING_ID}/pay`);
    expect([unknown.status, unknown.body]).toEqual([404, { error: 'not_found' }]);
  });

  it('answers 400 for an id that is not a uuid', async () => {
    const ctx = await setup();
    expect((await ctx.agent.delete('/api/expenses/month-bills/nope/pay')).status).toBe(400);
  });

  it('answers 401 without a session', async () => {
    const ctx = await setup();
    const res = await request(ctx.app).delete(`/api/expenses/month-bills/${MISSING_ID}/pay`);
    expect(res.status).toBe(401);
  });
});

describe('a bill whose amount varies', () => {
  it('is created without an amount and lists with none', async () => {
    const ctx = await setup();
    const bill = await newBill(ctx, { name: 'Electricity', amount: undefined });
    expect(bill.amountMinor).toBeNull();
    expect((await rowOf(ctx, 'Electricity')).amountMinor).toBeNull();
  });

  it('asks for the amount when it is paid without one', async () => {
    const ctx = await setup();
    await newBill(ctx, { name: 'Electricity', amount: null });
    const account = await addAccount(ctx.agent, 'AZN');
    const res = await payRow(ctx.agent, await rowOf(ctx, 'Electricity'), MONTH, account.id);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('amount_required');
  });

  it('is paid with the amount typed, in any account currency', async () => {
    const ctx = await setup();
    await addRates(ctx);
    await newBill(ctx, { name: 'Electricity', amount: null });
    const account = await addAccount(ctx.agent, 'USD');
    const res = await payRow(ctx.agent, await rowOf(ctx, 'Electricity'), MONTH, account.id, { amount: '31.40' });
    expect(res.status).toBe(201);
    expect(res.body.paid).toMatchObject({ amountMinor: -3140, currency: 'USD' });
    const [expense] = await ctx.deps.db.select().from(transactions).where(eq(transactions.accountId, account.id));
    expect(expense).toMatchObject({ originalAmountMinor: null, originalCurrency: null });
  });

  it('gets an amount through an edit, and loses it again with null', async () => {
    const ctx = await setup();
    const bill = await newBill(ctx, { name: 'Electricity', amount: null });
    const set = await ctx.agent.patch(`/api/expenses/bills/${bill.id}`).send({ amount: '40.00' });
    expect(set.body.amountMinor).toBe(4000);
    const cleared = await ctx.agent.patch(`/api/expenses/bills/${bill.id}`).send({ amount: null });
    expect(cleared.body.amountMinor).toBeNull();
  });
});
