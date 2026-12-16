import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { bills, monthBills } from '../src/modules/expenses/schema';
import {
  accountNames,
  billPaymentHistory,
  categoryIdByName,
  deleteMonthBillPayment,
  expensesBetween,
  incomeBetween,
  listCategoryViews,
  monthBillPayments,
} from '../src/modules/money/public';
import { accounts, categories, transactions } from '../src/modules/money/schema';
import { resetDb, seedAll, testDeps, testScope } from './helpers';

async function setup() {
  const { db } = await testDeps();
  const scope = await testScope();
  const [azn] = await db
    .insert(accounts)
    .values({
      userId: scope.userId,
      name: 'Kapital AZN',
      type: 'bank',
      currency: 'AZN',
      openingBalanceMinor: 0,
      openedOn: '2026-01-01',
    })
    .returning();
  const [usd] = await db
    .insert(accounts)
    .values({
      userId: scope.userId,
      name: 'Cash USD',
      type: 'cash',
      currency: 'USD',
      openingBalanceMinor: 0,
      openedOn: '2026-01-01',
    })
    .returning();
  const [groceries] = await db.select().from(categories).where(eq(categories.name, 'Groceries'));
  const [salary] = await db.select().from(categories).where(eq(categories.name, 'Salary'));
  const [subscriptions] = await db.select().from(categories).where(eq(categories.name, 'Subscriptions'));
  return {
    db,
    scope,
    azn: azn!.id,
    usd: usd!.id,
    groceries: groceries!.id,
    salary: salary!.id,
    subscriptions: subscriptions!.id,
  };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

async function newBill(ctx: Ctx, name: string): Promise<string> {
  const [row] = await ctx.db
    .insert(bills)
    .values({
      userId: ctx.scope.userId,
      name,
      amountMinor: 1000,
      currency: 'USD',
      categoryId: ctx.subscriptions,
      cadence: 'monthly',
      dueDay: 1,
    })
    .returning();
  return row!.id;
}

/** A stored one-off row of `month`, which needs no bill; answers its id. */
async function newMonthRow(ctx: Ctx, name: string, month: string): Promise<string> {
  const [row] = await ctx.db
    .insert(monthBills)
    .values({
      userId: ctx.scope.userId,
      month,
      name,
      amountMinor: 1000,
      currency: 'USD',
      categoryId: ctx.subscriptions,
      dueDate: `${month}-01`,
    })
    .returning();
  return row!.id;
}

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
  await seedAll();
});

describe('expensesBetween', () => {
  it('returns only expense rows, positive, in the account currency, both ends inclusive', async () => {
    const ctx = await setup();
    const row = (
      date: string,
      kind: 'expense' | 'income' | 'transfer' | 'correction' | 'to_crypto',
      amountMinor: number,
    ) => ({
      userId: ctx.scope.userId,
      accountId: ctx.usd,
      kind,
      amountMinor,
      categoryId: kind === 'expense' ? ctx.groceries : kind === 'income' ? ctx.salary : null,
      date,
      note: kind,
    });
    await ctx.db
      .insert(transactions)
      .values([
        { ...row('2026-12-01', 'expense', -1250), originalAmountMinor: 2125, originalCurrency: 'AZN' },
        row('2026-12-31', 'expense', -300),
        row('2026-11-30', 'expense', -999),
        row('2027-01-01', 'expense', -998),
        row('2026-12-10', 'income', 5000),
        row('2026-12-10', 'transfer', -700),
        row('2026-12-10', 'correction', -400),
        row('2026-12-10', 'to_crypto', -600),
      ]);

    const rows = await expensesBetween(ctx.scope, '2026-12-01', '2026-12-31');
    expect(rows.map(({ id, ...rest }) => rest).sort((a, b) => a.date.localeCompare(b.date))).toEqual([
      {
        accountId: ctx.usd,
        categoryId: ctx.groceries,
        amountMinor: 1250,
        currency: 'USD',
        date: '2026-12-01',
        note: 'expense',
        billId: null,
        monthBillId: null,
      },
      {
        accountId: ctx.usd,
        categoryId: ctx.groceries,
        amountMinor: 300,
        currency: 'USD',
        date: '2026-12-31',
        note: 'expense',
        billId: null,
        monthBillId: null,
      },
    ]);
    expect(rows.every((r) => typeof r.id === 'string')).toBe(true);
  });

  it('carries the bill and the month row an expense paid', async () => {
    const ctx = await setup();
    const billId = await newBill(ctx, 'Claude');
    const monthBillId = await newMonthRow(ctx, 'Claude', '2026-12');
    await ctx.db.insert(transactions).values({
      userId: ctx.scope.userId,
      accountId: ctx.azn,
      kind: 'expense',
      amountMinor: -1700,
      categoryId: ctx.subscriptions,
      date: '2026-12-01',
      billId,
      billMonth: '2026-12',
      monthBillId,
    });
    expect(await expensesBetween(ctx.scope, '2026-12-01', '2026-12-31')).toMatchObject([
      { billId, monthBillId, amountMinor: 1700, currency: 'AZN' },
    ]);
  });
});

describe('monthBillPayments', () => {
  it('maps each paid month row to its payment, in the account currency', async () => {
    const ctx = await setup();
    const [paidRow, otherPaid, unpaid] = await Promise.all(
      ['Claude', 'Spotify', 'Unpaid'].map((name) => newMonthRow(ctx, name, '2026-12')),
    );
    const [payment] = await ctx.db
      .insert(transactions)
      .values({
        userId: ctx.scope.userId,
        accountId: ctx.azn,
        kind: 'expense',
        amountMinor: -17000,
        originalAmountMinor: 10000,
        originalCurrency: 'USD',
        categoryId: ctx.subscriptions,
        date: '2026-12-01',
        monthBillId: paidRow,
      })
      .returning();
    await ctx.db.insert(transactions).values({
      userId: ctx.scope.userId,
      accountId: ctx.usd,
      kind: 'expense',
      amountMinor: -750,
      categoryId: ctx.subscriptions,
      date: '2026-12-02',
      monthBillId: otherPaid,
    });

    const payments = await monthBillPayments(ctx.scope, [paidRow!, unpaid!]);
    expect([...payments.keys()]).toEqual([paidRow]);
    expect(payments.get(paidRow!)).toEqual({
      transactionId: payment!.id,
      accountId: ctx.azn,
      amountMinor: -17000,
      currency: 'AZN',
      date: '2026-12-01',
    });
    expect([...(await monthBillPayments(ctx.scope, [otherPaid!])).keys()]).toEqual([otherPaid]);
    expect((await monthBillPayments(ctx.scope, [])).size).toBe(0);
  });
});

describe('billPaymentHistory', () => {
  it('lists every payment of one bill, newest month first, each in the paying account’s currency', async () => {
    const ctx = await setup();
    const rent = await newBill(ctx, 'Rent');
    const other = await newBill(ctx, 'Other');
    const rows = await ctx.db
      .insert(transactions)
      .values(
        [
          ['2026-10', ctx.usd, -1000, rent],
          ['2026-12', ctx.azn, -1700, rent],
          ['2026-11', ctx.usd, -1000, rent],
          ['2026-12', ctx.usd, -999, other],
        ].map(([month, accountId, amountMinor, billId]) => ({
          userId: ctx.scope.userId,
          accountId: accountId as string,
          kind: 'expense' as const,
          amountMinor: amountMinor as number,
          categoryId: ctx.subscriptions,
          date: `${month}-01`,
          billId: billId as string,
          billMonth: month as string,
        })),
      )
      .returning();

    const history = await billPaymentHistory(ctx.scope, rent);
    expect(history.map((payment) => payment.month)).toEqual(['2026-12', '2026-11', '2026-10']);
    expect(history[0]).toEqual({
      transactionId: rows.find((row) => row.billMonth === '2026-12' && row.billId === rent)!.id,
      accountId: ctx.azn,
      amountMinor: -1700,
      currency: 'AZN',
      date: '2026-12-01',
      month: '2026-12',
    });
    expect(await billPaymentHistory(ctx.scope, '00000000-0000-4000-8000-000000000000')).toEqual([]);
  });
});

describe('deleteMonthBillPayment', () => {
  it('removes only that row’s payment and says whether there was one', async () => {
    const ctx = await setup();
    const rows = await Promise.all(['2026-11', '2026-12'].map((month) => newMonthRow(ctx, 'Rent', month)));
    await ctx.db.insert(transactions).values(
      rows.map((monthBillId) => ({
        userId: ctx.scope.userId,
        accountId: ctx.azn,
        kind: 'expense' as const,
        amountMinor: -500,
        categoryId: ctx.subscriptions,
        date: '2026-12-01',
        monthBillId,
      })),
    );

    expect(await deleteMonthBillPayment(ctx.scope, rows[1]!)).toBe(true);
    expect(await deleteMonthBillPayment(ctx.scope, rows[1]!)).toBe(false);
    expect([...(await monthBillPayments(ctx.scope, rows)).keys()]).toEqual([rows[0]]);
  });
});

describe('listCategoryViews', () => {
  it('returns every category, archived and system ones included, by position', async () => {
    const ctx = await setup();
    await ctx.db.update(categories).set({ archived: true }).where(eq(categories.id, ctx.groceries));
    const views = await listCategoryViews(ctx.scope);
    expect(views.map((v) => v.position)).toEqual([...views.map((v) => v.position)].sort((a, b) => a - b));
    expect(views.find((v) => v.id === ctx.groceries)).toMatchObject({ name: 'Groceries', archived: true });
    expect(views.some((v) => v.kind === 'system')).toBe(true);
    expect(views).toHaveLength(17);
  });
});

describe('categoryIdByName', () => {
  it('finds a category by name and kind, and answers null for anything else', async () => {
    const ctx = await setup();
    expect(await categoryIdByName(ctx.scope, 'Subscriptions', 'expense')).toBe(ctx.subscriptions);
    expect(await categoryIdByName(ctx.scope, 'Subscriptions', 'income')).toBeNull();
    expect(await categoryIdByName(ctx.scope, 'Nope', 'expense')).toBeNull();
  });
});

describe('incomeBetween', () => {
  it('returns only income rows, positive, both ends inclusive', async () => {
    const ctx = await setup();
    const row = (
      date: string,
      kind: 'expense' | 'income' | 'transfer' | 'correction' | 'from_crypto',
      amountMinor: number,
      accountId = ctx.usd,
    ) => ({
      userId: ctx.scope.userId,
      accountId,
      kind,
      amountMinor,
      categoryId: kind === 'income' ? ctx.salary : kind === 'expense' ? ctx.groceries : null,
      date,
      note: kind,
    });
    await ctx.db
      .insert(transactions)
      .values([
        row('2026-12-01', 'income', 500000, ctx.azn),
        row('2026-12-31', 'income', 2500),
        row('2026-11-30', 'income', 999),
        row('2027-01-01', 'income', 998),
        row('2026-12-10', 'expense', -300),
        row('2026-12-10', 'transfer', 700),
        row('2026-12-10', 'correction', 400),
        row('2026-12-10', 'from_crypto', 600),
      ]);

    const rows = await incomeBetween(ctx.scope, '2026-12-01', '2026-12-31');
    expect(rows.map(({ id, ...rest }) => rest).sort((a, b) => a.date.localeCompare(b.date))).toEqual([
      {
        accountId: ctx.azn,
        categoryId: ctx.salary,
        amountMinor: 500000,
        currency: 'AZN',
        date: '2026-12-01',
      },
      { accountId: ctx.usd, categoryId: ctx.salary, amountMinor: 2500, currency: 'USD', date: '2026-12-31' },
    ]);
    expect(rows.every((r) => typeof r.id === 'string')).toBe(true);
  });
});

describe('accountNames', () => {
  it('names every account, archived ones too', async () => {
    const ctx = await setup();
    await ctx.db.update(accounts).set({ archived: true }).where(eq(accounts.id, ctx.usd));
    const names = await accountNames(ctx.scope);
    expect(names.get(ctx.azn)).toBe('Kapital AZN');
    expect(names.get(ctx.usd)).toBe('Cash USD');
    expect(names.size).toBe(2);
  });
});
