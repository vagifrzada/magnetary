import type { BillView, MonthBillView } from '@magnetary/shared';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { fixedClock } from '../src/clock';
import { bills } from '../src/db/schema';
import { expensesModule } from '../src/modules/expenses';
import { moduleDepsOf } from '../src/modules/runtime';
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
import { loggedInAgent, resetDb, seedAll, testDeps, testModules, testScope } from './helpers';

const DAY = 24 * 60 * 60 * 1000;

async function setup(today?: string) {
  const clock = fixedClock(today ?? '2026-12-08');
  const deps = await testDeps({ clock });
  const app = createApp(deps, testModules());
  return { clock, deps, app, agent: await loggedInAgent(app) };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

async function billsOf(ctx: Ctx): Promise<Record<string, BillView>> {
  const res = await ctx.agent.get('/api/expenses/bills?all=1');
  return Object.fromEntries((res.body as BillView[]).map((bill) => [bill.name, bill]));
}

const names = (bills: MonthBillView[]) => bills.map((bill) => bill.name);

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
  await seedAll();
  await seedTestBills(await testScope());
});

describe('GET /api/expenses/months/:month', () => {
  it('stores this month’s list on the first read, once', async () => {
    const ctx = await setup();
    const first = await monthOn(ctx.agent, '2026-12');
    const second = await monthOn(ctx.agent, '2026-12');
    expect(first).toMatchObject({ month: '2026-12', state: 'current' });
    expect(names(first.bills)).toEqual(['Claude', 'Spotify']);
    expect(first.bills.map((bill) => [bill.dueDate, bill.preview, bill.paid])).toEqual([
      ['2026-12-01', false, null],
      ['2026-12-01', false, null],
    ]);
    expect(second.bills.map((bill) => bill.id)).toEqual(first.bills.map((bill) => bill.id));
    const stored = await storedRows(ctx.deps.db, '2026-12');
    expect(stored.map((row) => row.id).sort()).toEqual(first.bills.map((bill) => bill.id).sort());
  });

  it('shows every field of a stored row', async () => {
    const ctx = await setup();
    const { Claude } = await billsOf(ctx);
    const [claude] = (await monthOn(ctx.agent, '2026-12')).bills;
    expect(claude).toEqual({
      id: expect.any(String),
      billId: Claude!.id,
      name: 'Claude',
      amountMinor: 10000,
      currency: 'USD',
      categoryId: await categoryId(ctx.deps.db, 'Subscriptions'),
      accountId: null,
      dueDate: '2026-12-01',
      paid: null,
      preview: false,
    });
  });

  it('previews a future month without storing it', async () => {
    const ctx = await setup();
    const { Claude, Spotify } = await billsOf(ctx);
    const view = await monthOn(ctx.agent, '2027-01');
    expect(view.state).toBe('future');
    expect(view.bills.map((bill) => [bill.id, bill.billId, bill.name, bill.preview])).toEqual([
      [`preview:${Claude!.id}`, Claude!.id, 'Claude', true],
      [`preview:${Spotify!.id}`, Spotify!.id, 'Spotify', true],
    ]);
    expect(await storedRows(ctx.deps.db, '2027-01')).toHaveLength(0);
  });

  it('never fills a past month', async () => {
    const ctx = await setup();
    expect(await monthOn(ctx.agent, '2026-11')).toEqual({
      month: '2026-11',
      state: 'past',
      bills: [],
      note: '',
      noteUpdatedAt: null,
    });
    expect(await storedRows(ctx.deps.db, '2026-11')).toHaveLength(0);
  });

  it('puts a yearly bill in its own month only, and day 31 on a short month’s last day', async () => {
    const ctx = await setup();
    const category = await categoryId(ctx.deps.db, 'Housing & utilities');
    await addBill(ctx.agent, billBody(category, { name: 'Leap', schedule: { kind: 'yearly', month: 2, day: 29 } }));
    await addBill(ctx.agent, billBody(category, { name: 'Loan', schedule: { kind: 'monthly', day: 31 } }));
    const february = await monthOn(ctx.agent, '2027-02');
    expect(february.bills.map((bill) => [bill.name, bill.dueDate])).toEqual([
      ['Claude', '2027-02-01'],
      ['Spotify', '2027-02-01'],
      ['Leap', '2027-02-28'],
      ['Loan', '2027-02-28'],
    ]);
    expect(names((await monthOn(ctx.agent, '2027-03')).bills)).not.toContain('Leap');
  });

  it('joins a new bill to this month whatever its due day', async () => {
    const ctx = await setup();
    const category = await categoryId(ctx.deps.db, 'Housing & utilities');
    await addBill(ctx.agent, billBody(category, { name: 'Rent', schedule: { kind: 'monthly', day: 1 } }));
    await addBill(ctx.agent, billBody(category, { name: 'Domain', schedule: { kind: 'yearly', month: 3, day: 10 } }));
    const december = await monthOn(ctx.agent, '2026-12');
    expect(december.bills.map((bill) => [bill.name, bill.dueDate])).toEqual([
      ['Claude', '2026-12-01'],
      ['Rent', '2026-12-01'],
      ['Spotify', '2026-12-01'],
    ]);
    const march = (await monthOn(ctx.agent, '2027-03')).bills.find((bill) => bill.name === 'Domain');
    expect(march).toMatchObject({ preview: true, dueDate: '2027-03-10' });
  });

  it('keeps this month’s list when a bill changes the same day', async () => {
    const ctx = await setup();
    const { Claude, Spotify } = await billsOf(ctx);
    const account = await addAccount(ctx.agent, 'USD');
    const before = await monthOn(ctx.agent, '2026-12');
    const paid = await payRow(ctx.agent, before.bills[0]!, '2026-12', account.id);
    expect(paid.status).toBe(201);
    const patch = (id: string, body: object) => ctx.agent.patch(`/api/expenses/bills/${id}`).send(body).expect(200);
    await patch(Claude!.id, { amount: '120.00', schedule: { kind: 'monthly', day: 15 } });
    for (const body of [{ on: false }, { on: true }, { archived: true }, { archived: false }]) {
      await patch(Spotify!.id, body);
    }

    const after = await monthOn(ctx.agent, '2026-12');
    const unpaid = ({ paid: _paid, ...rest }: MonthBillView) => rest;
    expect(after.bills.map(unpaid)).toEqual(before.bills.map(unpaid));
    expect(after.bills.map((bill) => [bill.amountMinor, bill.dueDate])).toEqual([
      [10000, '2026-12-01'],
      [750, '2026-12-01'],
    ]);
    expect(after.bills[0]!.paid).toEqual(paid.body.paid);
    expect(after.bills[1]!.paid).toBeNull();

    const january = (await monthOn(ctx.agent, '2027-01')).bills;
    expect(january.map((bill) => [bill.name, bill.amountMinor, bill.dueDate])).toEqual([
      ['Spotify', 750, '2027-01-01'],
      ['Claude', 12000, '2027-01-15'],
    ]);
  });

  it('stores the month with the values from before an edit made on a month that was not stored yet', async () => {
    const ctx = await setup();
    const { Claude } = await billsOf(ctx);
    expect(await storedRows(ctx.deps.db, '2026-12')).toEqual([]);
    await ctx.agent
      .patch(`/api/expenses/bills/${Claude!.id}`)
      .send({ amount: '120.00', schedule: { kind: 'monthly', day: 15 } })
      .expect(200);

    const december = await monthOn(ctx.agent, '2026-12');
    expect(december.bills.map((bill) => [bill.name, bill.amountMinor, bill.dueDate])).toEqual([
      ['Claude', 10000, '2026-12-01'],
      ['Spotify', 750, '2026-12-01'],
    ]);
    expect(await storedRows(ctx.deps.db, '2026-12')).toHaveLength(2);
  });

  it('starts a bill switched on today from next month', async () => {
    const ctx = await setup('2026-11-30');
    const category = await categoryId(ctx.deps.db, 'Housing & utilities');
    const gym = await addBill(ctx.agent, billBody(category, { name: 'Gym' }));
    await ctx.agent.patch(`/api/expenses/bills/${gym.id}`).send({ on: false }).expect(200);
    ctx.clock.advance(8 * DAY);
    const on = await ctx.agent.patch(`/api/expenses/bills/${gym.id}`).send({ on: true });
    expect(on.body.activeFrom).toBe('2027-01-01');
    expect(names((await monthOn(ctx.agent, '2026-12')).bills)).toEqual(['Claude', 'Spotify']);
    expect(names((await monthOn(ctx.agent, '2027-01')).bills)).toEqual(['Claude', 'Gym', 'Spotify']);
  });

  it('stores each bill once when ensures run together', async () => {
    const ctx = await setup();
    const job = expensesModule.jobs![0]!;
    await Promise.all([
      monthOn(ctx.agent, '2026-12'),
      monthOn(ctx.agent, '2026-12'),
      monthOn(ctx.agent, '2026-12'),
      ctx.agent.get('/api/home?currency=USD').expect(200),
      job.run(moduleDepsOf(ctx.deps, [expensesModule])),
    ]);
    expect(await storedRows(ctx.deps.db, '2026-12')).toHaveLength(2);
  });

  it('leaves out archived bills', async () => {
    const ctx = await setup();
    await ctx.deps.db.update(bills).set({ archivedAt: new Date() }).where(eq(bills.name, 'Spotify'));
    expect(names((await monthOn(ctx.agent, '2026-12')).bills)).toEqual(['Claude']);
    expect(names((await monthOn(ctx.agent, '2027-01')).bills)).toEqual(['Claude']);
  });

  it.each(['2026-13', '2026-1', '2026-12-01', 'december'])(
    'answers 400 for %s, which is not a month',
    async (month) => {
      const ctx = await setup();
      const res = await ctx.agent.get(`/api/expenses/months/${month}`);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('validation');
    },
  );
});
