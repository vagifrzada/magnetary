import { randomUUID } from 'node:crypto';
import type { MonthBillView } from '@magnetary/shared';
import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { fixedClock } from '../src/clock';
import { fxRates, monthBills, monthNotes, transactions } from '../src/db/schema';
import { expensesModule } from '../src/modules/expenses';
import { insertTransaction } from '../src/modules/money/public';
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
import { loggedInAgent, resetDb, seedAll, TEST_TODAY, testDeps, testModules, testScope } from './helpers';

const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const DAY = 24 * 60 * 60 * 1000;

async function setup() {
  const clock = fixedClock(TEST_TODAY);
  const deps = await testDeps({ clock });
  const app = createApp(deps, testModules());
  return { clock, deps, app, agent: await loggedInAgent(app) };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

/** A one-off through the API; `overrides` replace any field of the plumber's December bill. */
async function postOneOff(ctx: Ctx, month = '2026-12', overrides: Record<string, unknown> = {}) {
  const body = {
    name: 'Plumber',
    amount: '60.00',
    currency: 'AZN',
    categoryId: await categoryId(ctx.deps.db, 'Housing & utilities'),
    dueDate: '2026-12-20',
    ...overrides,
  };
  return ctx.agent.post(`/api/expenses/months/${month}/bills`).send(body);
}

async function rowOf(ctx: Ctx, name: string, month = '2026-12'): Promise<MonthBillView> {
  const row = (await monthOn(ctx.agent, month)).bills.find((bill) => bill.name === name);
  if (!row) throw new Error(`${name} is not in ${month}`);
  return row;
}

const names = (bills: MonthBillView[]) => bills.map((bill) => bill.name);

/** Waits until some other backend of this database is blocked on a lock: the request has reached the row we hold. */
async function waitForLockWait(db: Ctx['deps']['db']) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const { rows } = await db.execute(sql`
      select 1 from pg_stat_activity
      where datname = current_database() and pid <> pg_backend_pid() and wait_event_type = 'Lock'
    `);
    if (rows.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('No request ever waited on the row lock.');
}

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
  await seedAll();
  await seedTestBills(await testScope());
});

describe('POST /api/expenses/months/:month/bills', () => {
  it('adds a one-off bill to one month only', async () => {
    const ctx = await setup();
    await addBill(
      ctx.agent,
      billBody(await categoryId(ctx.deps.db, 'Housing & utilities'), {
        name: 'Rent',
        schedule: { kind: 'monthly', day: 28 },
      }),
    );
    const res = await postOneOff(ctx);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      billId: null,
      name: 'Plumber',
      amountMinor: 6000,
      currency: 'AZN',
      categoryId: await categoryId(ctx.deps.db, 'Housing & utilities'),
      accountId: null,
      dueDate: '2026-12-20',
      paid: null,
      preview: false,
    });
    const december = await monthOn(ctx.agent, '2026-12');
    expect(names(december.bills)).toEqual(['Claude', 'Spotify', 'Plumber', 'Rent']);
    expect(names((await monthOn(ctx.agent, '2027-01')).bills)).toEqual(['Claude', 'Spotify', 'Rent']);
    const listed = await ctx.agent.get('/api/expenses/bills?all=1');
    expect(names(listed.body)).not.toContain('Plumber');
  });

  it('stores a future month before adding a one-off to it', async () => {
    const ctx = await setup();
    const res = await postOneOff(ctx, '2027-01', { dueDate: '2027-01-20' });
    expect(res.status).toBe(201);
    const january = await monthOn(ctx.agent, '2027-01');
    expect(names(january.bills)).toEqual(['Claude', 'Spotify', 'Plumber']);
    expect(january.bills.map((bill) => bill.preview)).toEqual([false, false, false]);
    expect(await storedRows(ctx.deps.db, '2027-01')).toHaveLength(3);
  });

  it('refuses a one-off due outside its month, a bad body and an income category', async () => {
    const ctx = await setup();
    const outside = await postOneOff(ctx, '2026-12', { dueDate: '2027-01-02' });
    expect([outside.status, outside.body.error]).toEqual([400, 'not_in_month']);
    for (const extra of [
      { name: ' ' },
      { amount: '0' },
      { dueDate: 'soon' },
      { currency: 'JPY' },
      { id: 'nope' },
      { color: 'red' },
    ]) {
      const res = await postOneOff(ctx, '2026-12', extra);
      expect([res.status, res.body.error], JSON.stringify(extra)).toEqual([400, 'validation']);
    }
    const income = await postOneOff(ctx, '2026-12', { categoryId: await categoryId(ctx.deps.db, 'Salary') });
    expect([income.status, income.body.error]).toEqual([400, 'category_kind_mismatch']);
    const unknown = await postOneOff(ctx, '2026-12', { categoryId: MISSING_ID });
    expect([unknown.status, unknown.body.error]).toEqual([400, 'unknown_category']);
    expect(names((await monthOn(ctx.agent, '2026-12')).bills)).toEqual(['Claude', 'Spotify']);
  });

  it('answers 404 for a default account that does not exist', async () => {
    const ctx = await setup();
    const res = await postOneOff(ctx, '2026-12', { accountId: MISSING_ID });
    expect(res.status).toBe(404);
  });

  it('keeps a default account on the row', async () => {
    const ctx = await setup();
    const account = await addAccount(ctx.agent, 'AZN');
    const res = await postOneOff(ctx, '2026-12', { accountId: account.id });
    expect([res.status, res.body.accountId]).toEqual([201, account.id]);
  });

  it('pays and unpays a one-off', async () => {
    const ctx = await setup();
    await ctx.deps.db.insert(fxRates).values([{ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 }]);
    const account = await addAccount(ctx.agent, 'AZN');
    const oneOff = (await postOneOff(ctx)).body as MonthBillView;
    const paid = await payRow(ctx.agent, oneOff, '2026-12', account.id);
    expect(paid.status).toBe(201);
    expect(paid.body.paid).toMatchObject({ accountId: account.id, amountMinor: -6000 });
    const [expense] = await ctx.deps.db.select().from(transactions).where(eq(transactions.monthBillId, oneOff.id));
    expect(expense).toMatchObject({ billId: null, billMonth: '2026-12', monthBillId: oneOff.id, note: 'Plumber' });
    expect((await rowOf(ctx, 'Plumber')).paid).not.toBeNull();

    const unpaid = await ctx.agent.delete(`/api/expenses/month-bills/${oneOff.id}/pay`);
    expect(unpaid.status).toBe(204);
    expect((await rowOf(ctx, 'Plumber')).paid).toBeNull();
    expect(await ctx.deps.db.select().from(transactions).where(eq(transactions.monthBillId, oneOff.id))).toEqual([]);
  });
});

describe('POST /api/expenses/months/:month/bills with a client id', () => {
  const count = async (ctx: Ctx) => (await storedRows(ctx.deps.db, '2026-12')).length;

  it('creates once and answers the stored row again with 200 when the same id and body come twice', async () => {
    const ctx = await setup();
    const id = randomUUID();
    const first = await postOneOff(ctx, '2026-12', { id });
    const second = await postOneOff(ctx, '2026-12', { id });
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(first.body.id).toBe(id);
    expect(second.body).toEqual(first.body);
    expect(await count(ctx)).toBe(3);
  });

  it('answers the stored row again while it is paid', async () => {
    const ctx = await setup();
    await ctx.deps.db.insert(fxRates).values([{ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 }]);
    const account = await addAccount(ctx.agent, 'AZN');
    const id = randomUUID();
    const first = (await postOneOff(ctx, '2026-12', { id })).body as MonthBillView;
    await payRow(ctx.agent, first, '2026-12', account.id).expect(201);
    const again = await postOneOff(ctx, '2026-12', { id });
    expect([again.status, again.body.id]).toEqual([200, id]);
    expect(again.body.paid).not.toBeNull();
  });

  it('creates one row when the same id is posted twice at the same time', async () => {
    const ctx = await setup();
    const id = randomUUID();
    const [a, b] = await Promise.all([postOneOff(ctx, '2026-12', { id }), postOneOff(ctx, '2026-12', { id })]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(b.body).toEqual(a.body);
    expect(await count(ctx)).toBe(3);
  });

  it.each([
    ['another name', { name: 'Electrician' }],
    ['another amount', { amount: '61.00' }],
    ['another currency', { currency: 'USD' }],
    ['another due date', { dueDate: '2026-12-21' }],
    ['a default account', { accountId: randomUUID() }],
  ])('answers 409 id_conflict and changes nothing when the same id comes with %s', async (_name, change) => {
    const ctx = await setup();
    const id = randomUUID();
    const first = await postOneOff(ctx, '2026-12', { id });
    const res = await postOneOff(ctx, '2026-12', { id, ...change });
    expect([res.status, res.body]).toEqual([409, { error: 'id_conflict' }]);
    expect((await rowOf(ctx, 'Plumber')).id).toBe(first.body.id);
    expect(await count(ctx)).toBe(3);
  });

  it('answers 409 id_conflict for an id that belongs to a bill’s row or to another month', async () => {
    const ctx = await setup();
    const claude = await rowOf(ctx, 'Claude');
    const onBill = await postOneOff(ctx, '2026-12', { id: claude.id, name: 'Claude', amount: '100.00' });
    expect([onBill.status, onBill.body]).toEqual([409, { error: 'id_conflict' }]);
    const id = randomUUID();
    await postOneOff(ctx, '2026-12', { id });
    const other = await postOneOff(ctx, '2027-01', { id, dueDate: '2027-01-20' });
    expect([other.status, other.body]).toEqual([409, { error: 'id_conflict' }]);
  });
});

describe('removing a bill from a month', () => {
  it('drops a bill from one month so it never comes back', async () => {
    const ctx = await setup();
    const claude = await rowOf(ctx, 'Claude');
    const res = await ctx.agent.delete(`/api/expenses/month-bills/${claude.id}`);
    expect(res.status).toBe(204);
    expect(names((await monthOn(ctx.agent, '2026-12')).bills)).toEqual(['Spotify']);
    expect(names((await monthOn(ctx.agent, '2026-12')).bills)).toEqual(['Spotify']);
    const job = expensesModule.jobs![0]!;
    await job.run(moduleDepsOf(ctx.deps, [expensesModule]));
    expect(names((await monthOn(ctx.agent, '2026-12')).bills)).toEqual(['Spotify']);
    const [stored] = await ctx.deps.db.select().from(monthBills).where(eq(monthBills.id, claude.id));
    expect(stored!.droppedAt).not.toBeNull();
    expect(names((await monthOn(ctx.agent, '2027-01')).bills)).toEqual(['Claude', 'Spotify']);

    const account = await addAccount(ctx.agent, 'AZN');
    for (const answer of [
      await ctx.agent.post(`/api/expenses/month-bills/${claude.id}/pay`).send({ accountId: account.id }),
      await ctx.agent.post(`/api/expenses/months/2026-12/bills/${claude.billId}/pay`).send({ accountId: account.id }),
      await ctx.agent.delete(`/api/expenses/month-bills/${claude.id}/pay`),
      await ctx.agent.delete(`/api/expenses/month-bills/${claude.id}`),
      await ctx.agent.delete(`/api/expenses/months/2026-12/bills/${claude.billId}`),
    ]) {
      expect([answer.status, answer.body]).toEqual([404, { error: 'not_found' }]);
    }
  });

  it('drops a bill from a future month through its bill, storing the month', async () => {
    const ctx = await setup();
    const spotify = await rowOf(ctx, 'Spotify', '2027-01');
    expect(spotify.preview).toBe(true);
    const res = await ctx.agent.delete(`/api/expenses/months/2027-01/bills/${spotify.billId}`);
    expect(res.status).toBe(204);
    const january = await monthOn(ctx.agent, '2027-01');
    expect(january.bills.map((bill) => [bill.name, bill.preview])).toEqual([['Claude', false]]);
    expect(await storedRows(ctx.deps.db, '2027-01')).toHaveLength(2);
  });

  it('keeps a month’s other bills when one is dropped from the current month', async () => {
    const ctx = await setup();
    const claude = await rowOf(ctx, 'Claude');
    await ctx.agent.delete(`/api/expenses/months/2026-12/bills/${claude.billId}`).expect(204);
    expect(names((await monthOn(ctx.agent, '2026-12')).bills)).toEqual(['Spotify']);
  });

  it('deletes a one-off outright', async () => {
    const ctx = await setup();
    const oneOff = (await postOneOff(ctx)).body as MonthBillView;
    const res = await ctx.agent.delete(`/api/expenses/month-bills/${oneOff.id}`);
    expect(res.status).toBe(204);
    expect(names((await monthOn(ctx.agent, '2026-12')).bills)).toEqual(['Claude', 'Spotify']);
    expect(await ctx.deps.db.select().from(monthBills).where(eq(monthBills.id, oneOff.id))).toEqual([]);
    const again = await ctx.agent.delete(`/api/expenses/month-bills/${oneOff.id}`);
    expect([again.status, again.body]).toEqual([404, { error: 'not_found' }]);
  });

  it('refuses to remove a paid bill: 409 bill_paid', async () => {
    const ctx = await setup();
    await ctx.deps.db.insert(fxRates).values([{ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 }]);
    const account = await addAccount(ctx.agent, 'AZN');
    const claude = await rowOf(ctx, 'Claude');
    const oneOff = (await postOneOff(ctx)).body as MonthBillView;
    await payRow(ctx.agent, claude, '2026-12', account.id).expect(201);
    await payRow(ctx.agent, oneOff, '2026-12', account.id).expect(201);
    for (const path of [
      `/api/expenses/month-bills/${claude.id}`,
      `/api/expenses/months/2026-12/bills/${claude.billId}`,
      `/api/expenses/month-bills/${oneOff.id}`,
    ]) {
      const res = await ctx.agent.delete(path);
      expect([path, res.status, res.body]).toEqual([path, 409, { error: 'bill_paid' }]);
    }
    expect(names((await monthOn(ctx.agent, '2026-12')).bills)).toEqual(['Claude', 'Spotify', 'Plumber']);
    await ctx.agent.delete(`/api/expenses/month-bills/${claude.id}/pay`).expect(204);
    await ctx.agent.delete(`/api/expenses/month-bills/${claude.id}`).expect(204);
  });

  it('answers 404 for a bill that is not on the month’s list and 400 for a bad id', async () => {
    const ctx = await setup();
    const unknown = await ctx.agent.delete(`/api/expenses/months/2026-12/bills/${MISSING_ID}`);
    expect([unknown.status, unknown.body]).toEqual([404, { error: 'not_found' }]);
    const missing = await ctx.agent.delete(`/api/expenses/month-bills/${MISSING_ID}`);
    expect([missing.status, missing.body]).toEqual([404, { error: 'not_found' }]);
    const bad = await ctx.agent.delete('/api/expenses/month-bills/nope');
    expect([bad.status, bad.body.error]).toEqual([400, 'validation']);
  });

  it('does not bring a dropped bill back when the bill is edited', async () => {
    const ctx = await setup();
    const claude = await rowOf(ctx, 'Claude');
    await ctx.agent.delete(`/api/expenses/month-bills/${claude.id}`).expect(204);
    await ctx.agent.patch(`/api/expenses/bills/${claude.billId}`).send({ amount: '120.00' }).expect(200);
    expect(names((await monthOn(ctx.agent, '2026-12')).bills)).toEqual(['Spotify']);
  });
});

describe('a bill change and the months stored after this one', () => {
  /** Stores `month` early by paying Claude's preview in it, as paying January's rent in December does. */
  async function storeEarly(ctx: Ctx, month: string): Promise<void> {
    const usd = await addAccount(ctx.agent, 'USD', `Bank for ${month}`);
    const res = await payRow(ctx.agent, await rowOf(ctx, 'Claude', month), month, usd.id);
    expect(res.status).toBe(201);
  }

  /** The bill's row in `month` as the table holds it, dropped or not. */
  async function storedRowOf(ctx: Ctx, month: string, billId: string) {
    return (await storedRows(ctx.deps.db, month)).find((row) => row.billId === billId);
  }

  const patchBill = (ctx: Ctx, id: string, body: object) =>
    ctx.agent.patch(`/api/expenses/bills/${id}`).send(body).expect(200);

  it('copies a new name, amount, currency, category and account into an unpaid row of a stored later month', async () => {
    const ctx = await setup();
    await storeEarly(ctx, '2027-01');
    const spotify = await rowOf(ctx, 'Spotify', '2027-01');
    expect(spotify.preview).toBe(false);
    const entertainment = await categoryId(ctx.deps.db, 'Entertainment');
    const azn = await addAccount(ctx.agent, 'AZN');

    await patchBill(ctx, spotify.billId!, {
      name: 'Spotify Family',
      amount: '12.99',
      currency: 'AZN',
      categoryId: entertainment,
      accountId: azn.id,
    });

    expect(await rowOf(ctx, 'Spotify Family', '2027-01')).toEqual({
      ...spotify,
      name: 'Spotify Family',
      amountMinor: 1299,
      currency: 'AZN',
      categoryId: entertainment,
      accountId: azn.id,
    });
    // This month's row is a copy that stays as it was.
    expect(await rowOf(ctx, 'Spotify')).toMatchObject({ amountMinor: 750, currency: 'USD', accountId: null });
  });

  it('moves the due date of an unpaid row in a stored later month to the new due day', async () => {
    const ctx = await setup();
    await storeEarly(ctx, '2027-02');
    const spotify = await rowOf(ctx, 'Spotify', '2027-02');

    await patchBill(ctx, spotify.billId!, { schedule: { kind: 'monthly', day: 31 } });

    expect(await rowOf(ctx, 'Spotify', '2027-02')).toEqual({ ...spotify, dueDate: '2027-02-28' });
    expect((await rowOf(ctx, 'Spotify')).dueDate).toBe('2026-12-01');
  });

  it('takes a bill switched off off a stored later month, and a switch on brings it back as a preview', async () => {
    const ctx = await setup();
    await storeEarly(ctx, '2027-01');
    const spotify = await rowOf(ctx, 'Spotify', '2027-01');

    await patchBill(ctx, spotify.billId!, { on: false });

    expect(await storedRowOf(ctx, '2027-01', spotify.billId!)).toBeUndefined();
    expect(names((await monthOn(ctx.agent, '2027-01')).bills)).toEqual(['Claude']);
    expect(names((await monthOn(ctx.agent, '2026-12')).bills)).toEqual(['Claude', 'Spotify']);

    await patchBill(ctx, spotify.billId!, { on: true });
    expect((await rowOf(ctx, 'Spotify', '2027-01')).preview).toBe(true);
  });

  it('takes an archived bill off a stored later month, and a restore brings it back as a preview', async () => {
    const ctx = await setup();
    await storeEarly(ctx, '2027-01');
    const spotify = await rowOf(ctx, 'Spotify', '2027-01');

    await patchBill(ctx, spotify.billId!, { archived: true });

    expect(await storedRowOf(ctx, '2027-01', spotify.billId!)).toBeUndefined();
    expect(names((await monthOn(ctx.agent, '2027-01')).bills)).toEqual(['Claude']);
    expect(names((await monthOn(ctx.agent, '2026-12')).bills)).toEqual(['Claude', 'Spotify']);

    await patchBill(ctx, spotify.billId!, { archived: false });
    expect((await rowOf(ctx, 'Spotify', '2027-01')).preview).toBe(true);
  });

  it('takes a yearly bill moved to another month off a stored month, and stores it in its new month when that comes', async () => {
    const ctx = await setup();
    const category = await categoryId(ctx.deps.db, 'Housing & utilities');
    const domain = await addBill(
      ctx.agent,
      billBody(category, { name: 'Domain', amount: '20.00', schedule: { kind: 'yearly', month: 1, day: 10 } }),
    );
    await storeEarly(ctx, '2027-01');
    await storeEarly(ctx, '2027-02');
    expect(await storedRowOf(ctx, '2027-01', domain.id)).toBeDefined();
    expect(await storedRowOf(ctx, '2027-02', domain.id)).toBeUndefined();

    await patchBill(ctx, domain.id, { schedule: { kind: 'yearly', month: 2, day: 10 } });

    expect(await storedRowOf(ctx, '2027-01', domain.id)).toBeUndefined();
    expect(names((await monthOn(ctx.agent, '2027-01')).bills)).toEqual(['Claude', 'Spotify']);
    const february = await rowOf(ctx, 'Domain', '2027-02');
    expect([february.preview, february.dueDate]).toEqual([true, '2027-02-10']);

    ctx.clock.advance(60 * DAY);
    const stored = await rowOf(ctx, 'Domain', '2027-02');
    expect([stored.preview, stored.dueDate, stored.amountMinor]).toEqual([false, '2027-02-10', 2000]);
  });

  it('leaves a paid row of a stored later month as it was', async () => {
    const ctx = await setup();
    await storeEarly(ctx, '2027-01');
    const claude = await rowOf(ctx, 'Claude', '2027-01');
    expect(claude.paid).not.toBeNull();

    await patchBill(ctx, claude.billId!, {
      name: 'Claude Max',
      amount: '200.00',
      schedule: { kind: 'monthly', day: 15 },
    });
    await patchBill(ctx, claude.billId!, { on: false });
    await patchBill(ctx, claude.billId!, { archived: true });

    expect(await rowOf(ctx, 'Claude', '2027-01')).toEqual(claude);
  });

  it('leaves a row dropped from a stored later month dropped', async () => {
    const ctx = await setup();
    await storeEarly(ctx, '2027-01');
    const spotify = await rowOf(ctx, 'Spotify', '2027-01');
    await ctx.agent.delete(`/api/expenses/month-bills/${spotify.id}`).expect(204);
    const dropped = await storedRowOf(ctx, '2027-01', spotify.billId!);

    await patchBill(ctx, spotify.billId!, { amount: '9.00', schedule: { kind: 'monthly', day: 5 } });
    await patchBill(ctx, spotify.billId!, { on: false });
    await patchBill(ctx, spotify.billId!, { on: true });

    expect(await storedRowOf(ctx, '2027-01', spotify.billId!)).toEqual(dropped);
    expect(names((await monthOn(ctx.agent, '2027-01')).bills)).toEqual(['Claude']);
  });

  it('lets a payment of a later month’s row finish while the bill changes, and keeps the paid copy', async () => {
    const ctx = await setup();
    await storeEarly(ctx, '2027-01');
    const spotify = await rowOf(ctx, 'Spotify', '2027-01');
    const account = await addAccount(ctx.agent, 'USD');
    let patching: ReturnType<typeof ctx.agent.patch> | undefined;
    await ctx.deps.db.transaction(async (tx) => {
      // A payment locks its row first, and the change of the bill waits for it.
      await tx.select().from(monthBills).where(eq(monthBills.id, spotify.id)).for('update');
      patching = ctx.agent.patch(`/api/expenses/bills/${spotify.billId}`).send({ amount: '9.00' });
      void patching.then(() => undefined);
      await waitForLockWait(ctx.deps.db);
      // Then its expense names the bill, which must not wait on the change.
      await insertTransaction(
        { ...(await testScope()), db: tx },
        {
          accountId: account.id,
          kind: 'expense',
          amountMinor: -750,
          categoryId: spotify.categoryId,
          date: '2026-12-08',
          note: 'Spotify',
          billId: spotify.billId,
          billMonth: '2027-01',
          monthBillId: spotify.id,
        },
      );
    });
    const res = await patching!;
    expect(res.status).toBe(200);
    expect(await rowOf(ctx, 'Spotify', '2027-01')).toMatchObject({ amountMinor: 750, paid: expect.anything() });
  });

  it('never changes the rows of the current month or a past one', async () => {
    const ctx = await setup();
    await monthOn(ctx.agent, '2026-12');
    ctx.clock.advance(33 * DAY);
    await monthOn(ctx.agent, '2027-01');
    await storeEarly(ctx, '2027-02');
    const spotify = await rowOf(ctx, 'Spotify', '2027-02');

    await patchBill(ctx, spotify.billId!, { amount: '9.00' });

    const amounts = async (month: string) => (await storedRowOf(ctx, month, spotify.billId!))?.amountMinor;
    expect([await amounts('2026-12'), await amounts('2027-01'), await amounts('2027-02')]).toEqual([750, 750, 900]);

    await patchBill(ctx, spotify.billId!, { on: false });
    expect([await amounts('2026-12'), await amounts('2027-01'), await amounts('2027-02')]).toEqual([
      750,
      750,
      undefined,
    ]);
  });
});

describe('a drop and a payment of the same row', () => {
  it('answers 404 for a payment that was waiting on a drop, and records no expense', async () => {
    const ctx = await setup();
    const claude = await rowOf(ctx, 'Claude');
    const account = await addAccount(ctx.agent, 'USD');
    let paying: ReturnType<typeof payRow> | undefined;
    await ctx.deps.db.transaction(async (tx) => {
      await tx
        .update(monthBills)
        .set({ droppedAt: sql`now()` })
        .where(eq(monthBills.id, claude.id));
      paying = payRow(ctx.agent, claude, '2026-12', account.id);
      void paying.then(() => undefined);
      await waitForLockWait(ctx.deps.db);
    });
    const res = await paying!;
    expect([res.status, res.body]).toEqual([404, { error: 'not_found' }]);
    expect(await ctx.deps.db.select().from(transactions).where(eq(transactions.monthBillId, claude.id))).toEqual([]);
  });

  it('answers 409 bill_paid for a drop that was waiting on a payment, and keeps the row', async () => {
    const ctx = await setup();
    const claude = await rowOf(ctx, 'Claude');
    const account = await addAccount(ctx.agent, 'USD');
    let dropping: ReturnType<typeof ctx.agent.delete> | undefined;
    await ctx.deps.db.transaction(async (tx) => {
      await insertTransaction(
        { ...(await testScope()), db: tx },
        {
          accountId: account.id,
          kind: 'expense',
          amountMinor: -10000,
          categoryId: claude.categoryId,
          date: '2026-12-08',
          note: 'Claude',
          billId: claude.billId,
          billMonth: '2026-12',
          monthBillId: claude.id,
        },
      );
      dropping = ctx.agent.delete(`/api/expenses/month-bills/${claude.id}`);
      void dropping.then(() => undefined);
      await waitForLockWait(ctx.deps.db);
    });
    const res = await dropping!;
    expect([res.status, res.body]).toEqual([409, { error: 'bill_paid' }]);
    const [stored] = await ctx.deps.db.select().from(monthBills).where(eq(monthBills.id, claude.id));
    expect(stored!.droppedAt).toBeNull();
    expect((await rowOf(ctx, 'Claude')).paid).not.toBeNull();
  });
});

describe('a one-off in a past month', () => {
  it('is stored as a row of that month, which is never filled otherwise', async () => {
    const ctx = await setup();
    const res = await postOneOff(ctx, '2026-11', { dueDate: '2026-11-20' });
    expect([res.status, res.body.dueDate, res.body.preview]).toEqual([201, '2026-11-20', false]);
    const november = await monthOn(ctx.agent, '2026-11');
    expect([november.state, names(november.bills)]).toEqual(['past', ['Plumber']]);
    expect(await storedRows(ctx.deps.db, '2026-11')).toHaveLength(1);
  });
});

describe('PUT /api/expenses/months/:month/note', () => {
  const put = (ctx: Ctx, month: string, body: string) =>
    ctx.agent.put(`/api/expenses/months/${month}/note`).send({ body });

  it('saves, replaces and clears a month’s note, without storing a future month’s list', async () => {
    const ctx = await setup();
    expect((await monthOn(ctx.agent, '2026-12')).note).toBe('');
    const saved = await put(ctx, '2026-12', '**Rent** goes up in January');
    expect(saved.status).toBe(200);
    expect((await monthOn(ctx.agent, '2026-12')).note).toBe('**Rent** goes up in January');
    await put(ctx, '2026-12', 'Second thoughts').expect(200);
    expect((await monthOn(ctx.agent, '2026-12')).note).toBe('Second thoughts');
    expect(await ctx.deps.db.select().from(monthNotes)).toHaveLength(1);
    await put(ctx, '2026-12', '').expect(200);
    expect((await monthOn(ctx.agent, '2026-12')).note).toBe('');
    expect(await ctx.deps.db.select().from(monthNotes)).toEqual([]);

    await put(ctx, '2027-02', 'Holiday month').expect(200);
    expect(await storedRows(ctx.deps.db, '2027-02')).toEqual([]);
    const february = await monthOn(ctx.agent, '2027-02');
    expect([february.note, february.bills.every((bill) => bill.preview)]).toEqual(['Holiday month', true]);
  });

  it('leaves the month’s list alone, a past month’s too', async () => {
    const ctx = await setup();
    await put(ctx, '2026-11', 'Last month').expect(200);
    expect(await monthOn(ctx.agent, '2026-11')).toMatchObject({ state: 'past', bills: [], note: 'Last month' });
    expect(await storedRows(ctx.deps.db, '2026-11')).toEqual([]);
  });

  it('answers 400 for a body that is not a note', async () => {
    const ctx = await setup();
    for (const body of [{}, { body: 5 }, { body: 'x'.repeat(5001) }]) {
      const res = await ctx.agent.put('/api/expenses/months/2026-12/note').send(body);
      expect([res.status, res.body.error], JSON.stringify(body)).toEqual([400, 'validation']);
    }
  });
});

describe('a month that is not one', () => {
  it('answers 400 on every month path', async () => {
    const ctx = await setup();
    const requests = [
      ctx.agent.get('/api/expenses/months/2026-13'),
      ctx.agent.post('/api/expenses/months/2026-13/bills').send({}),
      ctx.agent.delete(`/api/expenses/months/2026-13/bills/${MISSING_ID}`),
      ctx.agent.put('/api/expenses/months/2026-13/note').send({ body: 'x' }),
    ];
    for (const res of await Promise.all(requests)) {
      expect([res.status, res.body.error]).toEqual([400, 'validation']);
    }
    expect(await ctx.deps.db.select().from(monthNotes)).toEqual([]);
  });
});
