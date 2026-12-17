import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { balanceOf } from '../src/modules/money/accounts/service';
import { createApp } from '../src/app';
import { accounts, bills, categories, fxRates, transactions } from '../src/db/schema';
import { getUnrecordedId } from '../src/modules/money/seed';
import { insertTransaction } from '../src/modules/money/transactions/service';
import { cryptoUsdMinor } from '../src/modules/crypto/service';
import { loggedInAgent, resetDb, seedAll, TEST_TODAY, testDeps, testModules, testScope } from './helpers';
import { seedWallet } from './wallet-fixtures';

const MISSING_ID = '00000000-0000-4000-8000-000000000000';

async function setup() {
  const deps = await testDeps();
  const app = createApp(deps, testModules());
  return { deps, app, agent: await loggedInAgent(app), scope: await testScope() };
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

async function categoryId(ctx: Ctx, name: string): Promise<string> {
  const [row] = await ctx.deps.db.select().from(categories).where(eq(categories.name, name));
  return row!.id;
}

async function archive(ctx: Ctx, accountId: string): Promise<void> {
  await ctx.deps.db.update(accounts).set({ archived: true }).where(eq(accounts.id, accountId));
}

function expenseBody(accountId: string, groceries: string, extra: Record<string, unknown> = {}) {
  return { accountId, kind: 'expense', amount: '12.50', categoryId: groceries, date: TEST_TODAY, ...extra };
}

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
  await seedAll();
});

describe('POST /api/money/transactions', () => {
  it('stores an expense as a negative amount', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const groceries = await categoryId(ctx, 'Groceries');
    const res = await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(account.id, groceries, { note: 'Bazarstore' }));
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      accountId: account.id,
      kind: 'expense',
      amountMinor: -1250,
      currency: 'AZN',
      originalAmountMinor: null,
      originalCurrency: null,
      categoryId: groceries,
      extraCategoryIds: [],
      tagIds: [],
      date: TEST_TODAY,
      note: 'Bazarstore',
      transferGroupId: null,
      billId: null,
      billMonth: null,
    });
  });

  it('stores income as a positive amount with an empty note by default', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const salary = await categoryId(ctx, 'Salary');
    const res = await ctx.agent
      .post('/api/money/transactions')
      .send({ accountId: account.id, kind: 'income', amount: '2000', categoryId: salary, date: TEST_TODAY });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ kind: 'income', amountMinor: 200000, note: '' });
  });

  it('keeps a client-supplied id', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const id = randomUUID();
    const res = await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(account.id, await categoryId(ctx, 'Groceries'), { id }));
    expect(res.status).toBe(201);
    expect(res.body.id).toBe(id);
  });

  it('creates one row when the same id is posted twice', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const body = expenseBody(account.id, await categoryId(ctx, 'Groceries'), { id: randomUUID() });
    const first = await ctx.agent.post('/api/money/transactions').send(body);
    const second = await ctx.agent.post('/api/money/transactions').send(body);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    const list = await ctx.agent.get('/api/money/transactions?month=2026-12');
    expect(list.body).toHaveLength(1);
    expect((await ctx.agent.get('/api/money/accounts')).body[0].balanceMinor).toBe(150000 - 1250);
  });

  it('creates one row when the same id is posted twice at the same time', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const body = expenseBody(account.id, await categoryId(ctx, 'Groceries'), { id: randomUUID() });
    const [a, b] = await Promise.all([
      ctx.agent.post('/api/money/transactions').send(body),
      ctx.agent.post('/api/money/transactions').send(body),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(1);
  });

  it('answers 200 for a repeat even after the account was archived', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const body = expenseBody(account.id, await categoryId(ctx, 'Groceries'), { id: randomUUID() });
    await ctx.agent.post('/api/money/transactions').send(body).expect(201);
    await archive(ctx, account.id);
    await ctx.agent.post('/api/money/transactions').send(body).expect(200);
  });

  it('answers 409 id_conflict and changes nothing when the same id comes with another amount', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const body = expenseBody(account.id, await categoryId(ctx, 'Groceries'), { id: randomUUID() });
    const first = await ctx.agent.post('/api/money/transactions').send(body);
    const second = await ctx.agent.post('/api/money/transactions').send({ ...body, amount: '99.00' });
    expect(second.status).toBe(409);
    expect(second.body.error).toBe('id_conflict');
    const rows = await ctx.deps.db.select().from(transactions);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.amountMinor).toBe(first.body.amountMinor);
  });

  it('stores the original amount and currency as given', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const res = await ctx.agent.post('/api/money/transactions').send(
      expenseBody(account.id, await categoryId(ctx, 'Travel'), {
        amount: '170.00',
        originalAmount: '100.00',
        originalCurrency: 'USD',
      }),
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ amountMinor: -17000, originalAmountMinor: 10000, originalCurrency: 'USD' });
    const list = await ctx.agent.get('/api/money/transactions?month=2026-12');
    expect(list.body[0]).toMatchObject({ originalAmountMinor: 10000, originalCurrency: 'USD' });
  });

  it('requires both original amount and currency', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const groceries = await categoryId(ctx, 'Groceries');
    const onlyAmount = await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(account.id, groceries, { originalAmount: '5.00' }));
    const onlyCurrency = await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(account.id, groceries, { originalCurrency: 'USD' }));
    expect(onlyAmount.status).toBe(400);
    expect(onlyCurrency.status).toBe(400);
  });

  it('rejects an income category on an expense and an expense category on income', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const wrongExpense = await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(account.id, await categoryId(ctx, 'Salary')));
    expect(wrongExpense.status).toBe(400);
    expect(wrongExpense.body.error).toBe('category_kind_mismatch');
    const wrongIncome = await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(account.id, await categoryId(ctx, 'Groceries'), { kind: 'income' }));
    expect(wrongIncome.status).toBe(400);
    expect(wrongIncome.body.error).toBe('category_kind_mismatch');
  });

  it('rejects the system category on an expense and on income', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const unrecorded = await getUnrecordedId(ctx.scope);
    for (const kind of ['expense', 'income']) {
      const res = await ctx.agent.post('/api/money/transactions').send(expenseBody(account.id, unrecorded, { kind }));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('category_kind_mismatch');
    }
  });

  it('rejects an unknown category with unknown_category', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const res = await ctx.agent.post('/api/money/transactions').send(expenseBody(account.id, MISSING_ID));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('unknown_category');
  });

  it('answers 404 for an unknown account', async () => {
    const ctx = await setup();
    const res = await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(MISSING_ID, await categoryId(ctx, 'Groceries')));
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('not_found');
  });

  it('answers 409 account_archived for an archived account and stores nothing', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    await archive(ctx, account.id);
    const res = await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(account.id, await categoryId(ctx, 'Groceries')));
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('account_archived');
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });

  it.each([
    ['a zero amount', { amount: '0' }],
    ['a zero amount with decimals', { amount: '0.00' }],
    ['three decimals', { amount: '12.505' }],
    ['a negative amount', { amount: '-5.00' }],
    ['a comma decimal', { amount: '12,50' }],
    ['a missing amount', { amount: undefined }],
    ['a bad date', { date: '2026-13-45' }],
    ['a date in another format', { date: '08.12.2026' }],
    ['a bad account id', { accountId: 'not-a-uuid' }],
    ['a bad category id', { categoryId: 'not-a-uuid' }],
    ['a bad transaction id', { id: 'not-a-uuid' }],
    ['a kind that is not expense or income', { kind: 'transfer' }],
    ['a note over 500 characters', { note: 'x'.repeat(501) }],
    ['an unknown original currency', { originalAmount: '1.00', originalCurrency: 'XYZ' }],
    ['an original amount of zero', { originalAmount: '0', originalCurrency: 'USD' }],
  ])('rejects %s with 400', async (_name, extra) => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const res = await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(account.id, await categoryId(ctx, 'Groceries'), extra));
    expect(res.status).toBe(400);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });

  it('rejects an amount too large to store with 400', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const res = await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(account.id, await categoryId(ctx, 'Groceries'), { amount: '99999999999999999.00' }));
    expect(res.status).toBe(400);
  });
});

describe('insertTransaction', () => {
  it('inserts inside a database transaction and rolls back with it', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const groceries = await categoryId(ctx, 'Groceries');
    await expect(
      ctx.deps.db.transaction(async (tx) => {
        const view = await insertTransaction(
          { ...ctx.scope, db: tx },
          {
            accountId: account.id,
            kind: 'expense',
            amountMinor: -500,
            categoryId: groceries,
            date: TEST_TODAY,
          },
        );
        expect(view).toMatchObject({ amountMinor: -500, currency: 'AZN', note: '' });
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });

  it('refuses an archived account', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    await archive(ctx, account.id);
    await expect(
      insertTransaction(ctx.scope, {
        accountId: account.id,
        kind: 'expense',
        amountMinor: -500,
        categoryId: await categoryId(ctx, 'Groceries'),
        date: TEST_TODAY,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'account_archived' });
  });
});

describe('POST /api/money/transfers', () => {
  it('records a transfer as a linked pair and deletes both', async () => {
    const ctx = await setup();
    const azn = await createAccount(ctx.agent, { name: 'Kapital AZN', openingBalance: '1500.00' });
    const usd = await createAccount(ctx.agent, { name: 'Wise USD', currency: 'USD', openingBalance: '0.00' });
    const res = await ctx.agent.post('/api/money/transfers').send({
      fromAccountId: azn.id,
      toAccountId: usd.id,
      amountOut: '170',
      amountIn: '100',
      date: TEST_TODAY,
      note: 'top up',
    });
    expect(res.status).toBe(201);
    const { out, in: incoming } = res.body;
    expect(out).toMatchObject({
      accountId: azn.id,
      kind: 'transfer',
      amountMinor: -17000,
      currency: 'AZN',
      categoryId: null,
      note: 'top up',
    });
    expect(incoming).toMatchObject({
      accountId: usd.id,
      kind: 'transfer',
      amountMinor: 10000,
      currency: 'USD',
      categoryId: null,
      note: 'top up',
    });
    expect(out.transferGroupId).toEqual(expect.any(String));
    expect(incoming.transferGroupId).toBe(out.transferGroupId);

    expect(await balanceOf(ctx.scope, azn.id)).toBe(150000 - 17000);
    expect(await balanceOf(ctx.scope, usd.id)).toBe(10000);

    await ctx.agent.delete(`/api/money/transactions/${out.id}`).expect(204);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
    expect(await balanceOf(ctx.scope, usd.id)).toBe(0);
  });

  it('deletes both rows when the incoming side is deleted', async () => {
    const ctx = await setup();
    const a = await createAccount(ctx.agent, { name: 'A' });
    const b = await createAccount(ctx.agent, { name: 'B' });
    const res = await ctx.agent
      .post('/api/money/transfers')
      .send({ fromAccountId: a.id, toAccountId: b.id, amountOut: '10', amountIn: '10', date: TEST_TODAY });
    await ctx.agent.delete(`/api/money/transactions/${res.body.in.id}`).expect(204);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });

  it('stores AZN to USD amounts as given, with no conversion', async () => {
    const ctx = await setup();
    const azn = await createAccount(ctx.agent);
    const usd = await createAccount(ctx.agent, { name: 'USD', currency: 'USD', openingBalance: '0' });
    const res = await ctx.agent
      .post('/api/money/transfers')
      .send({ fromAccountId: azn.id, toAccountId: usd.id, amountOut: '170.00', amountIn: '100.00', date: TEST_TODAY });
    expect(res.body.out.amountMinor).toBe(-17000);
    expect(res.body.in.amountMinor).toBe(10000);
  });

  it('keeps each side in the list and on the account balances', async () => {
    const ctx = await setup();
    const a = await createAccount(ctx.agent, { name: 'A' });
    const b = await createAccount(ctx.agent, { name: 'B', openingBalance: '0' });
    await ctx.agent
      .post('/api/money/transfers')
      .send({ fromAccountId: a.id, toAccountId: b.id, amountOut: '25.00', amountIn: '25.00', date: TEST_TODAY })
      .expect(201);
    const list = await ctx.agent.get('/api/money/transactions?month=2026-12&kind=transfer');
    expect(
      list.body.map((row: { amountMinor: number }) => row.amountMinor).sort((x: number, y: number) => x - y),
    ).toEqual([-2500, 2500]);
    const accountList = await ctx.agent.get('/api/money/accounts');
    expect(accountList.body.map((acc: { balanceMinor: number }) => acc.balanceMinor)).toEqual([147500, 2500]);
  });

  it('rejects a transfer to the same account', async () => {
    const ctx = await setup();
    const a = await createAccount(ctx.agent);
    const res = await ctx.agent
      .post('/api/money/transfers')
      .send({ fromAccountId: a.id, toAccountId: a.id, amountOut: '10', amountIn: '10', date: TEST_TODAY });
    expect(res.status).toBe(400);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });

  it.each(['from', 'to'])('answers 409 and inserts nothing when the %s account is archived', async (side) => {
    const ctx = await setup();
    const a = await createAccount(ctx.agent, { name: 'A' });
    const b = await createAccount(ctx.agent, { name: 'B' });
    await archive(ctx, side === 'from' ? a.id : b.id);
    const res = await ctx.agent
      .post('/api/money/transfers')
      .send({ fromAccountId: a.id, toAccountId: b.id, amountOut: '10', amountIn: '10', date: TEST_TODAY });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('account_archived');
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });

  it.each(['from', 'to'])('answers 404 and inserts nothing when the %s account is unknown', async (side) => {
    const ctx = await setup();
    const a = await createAccount(ctx.agent);
    const res = await ctx.agent.post('/api/money/transfers').send({
      fromAccountId: side === 'from' ? MISSING_ID : a.id,
      toAccountId: side === 'from' ? a.id : MISSING_ID,
      amountOut: '10',
      amountIn: '10',
      date: TEST_TODAY,
    });
    expect(res.status).toBe(404);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });

  it.each([
    ['a zero amount out', { amountOut: '0' }],
    ['a zero amount in', { amountIn: '0.00' }],
    ['a negative amount in', { amountIn: '-1' }],
    ['three decimals', { amountOut: '1.005' }],
    ['a bad date', { date: 'yesterday' }],
    ['a bad account id', { fromAccountId: 'nope' }],
    ['a missing amount in', { amountIn: undefined }],
    ['a note over 500 characters', { note: 'x'.repeat(501) }],
  ])('rejects %s with 400', async (_name, extra) => {
    const ctx = await setup();
    const a = await createAccount(ctx.agent, { name: 'A' });
    const b = await createAccount(ctx.agent, { name: 'B' });
    const res = await ctx.agent
      .post('/api/money/transfers')
      .send({ fromAccountId: a.id, toAccountId: b.id, amountOut: '10', amountIn: '10', date: TEST_TODAY, ...extra });
    expect(res.status).toBe(400);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });
});

describe('POST /api/money/transfers with a client id', () => {
  async function twoAccounts(ctx: Ctx) {
    const azn = await createAccount(ctx.agent, { name: 'Kapital AZN', openingBalance: '1500.00' });
    const usd = await createAccount(ctx.agent, { name: 'Wise USD', currency: 'USD', openingBalance: '0.00' });
    return { azn, usd };
  }
  const transferBody = (from: string, to: string, extra: Record<string, unknown> = {}) => ({
    fromAccountId: from,
    toAccountId: to,
    amountOut: '170',
    amountIn: '100',
    date: TEST_TODAY,
    note: 'top up',
    ...extra,
  });

  it('uses the id as the transfer group id', async () => {
    const ctx = await setup();
    const { azn, usd } = await twoAccounts(ctx);
    const id = randomUUID();
    const res = await ctx.agent.post('/api/money/transfers').send(transferBody(azn.id, usd.id, { id }));
    expect(res.status).toBe(201);
    expect(res.body.out.transferGroupId).toBe(id);
    expect(res.body.in.transferGroupId).toBe(id);
  });

  it('answers 200 with the same pair and creates nothing when the same body is posted again', async () => {
    const ctx = await setup();
    const { azn, usd } = await twoAccounts(ctx);
    const body = transferBody(azn.id, usd.id, { id: randomUUID() });
    const first = await ctx.agent.post('/api/money/transfers').send(body);
    const second = await ctx.agent.post('/api/money/transfers').send(body);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(2);
    expect(await balanceOf(ctx.scope, azn.id)).toBe(150000 - 17000);
  });

  it('answers 200 for a repeat even after an account was archived', async () => {
    const ctx = await setup();
    const { azn, usd } = await twoAccounts(ctx);
    const body = transferBody(azn.id, usd.id, { id: randomUUID() });
    await ctx.agent.post('/api/money/transfers').send(body).expect(201);
    await archive(ctx, usd.id);
    await ctx.agent.post('/api/money/transfers').send(body).expect(200);
  });

  it.each([
    ['another amount going out', { amountOut: '171' }],
    ['another amount coming in', { amountIn: '101' }],
    ['another date', { date: '2026-12-01' }],
    ['another note', { note: 'else' }],
  ])('answers 409 id_conflict and changes nothing when the same id comes with %s', async (_name, change) => {
    const ctx = await setup();
    const { azn, usd } = await twoAccounts(ctx);
    const body = transferBody(azn.id, usd.id, { id: randomUUID() });
    await ctx.agent.post('/api/money/transfers').send(body).expect(201);
    const res = await ctx.agent.post('/api/money/transfers').send({ ...body, ...change });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('id_conflict');
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(2);
  });

  it('answers 409 id_conflict when the same id comes with the accounts swapped', async () => {
    const ctx = await setup();
    const { azn, usd } = await twoAccounts(ctx);
    const body = transferBody(azn.id, usd.id, { id: randomUUID() });
    await ctx.agent.post('/api/money/transfers').send(body).expect(201);
    const res = await ctx.agent
      .post('/api/money/transfers')
      .send({ ...body, fromAccountId: usd.id, toAccountId: azn.id });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('id_conflict');
  });

  it('creates one pair when the same id is posted twice at the same time', async () => {
    const ctx = await setup();
    const { azn, usd } = await twoAccounts(ctx);
    const body = transferBody(azn.id, usd.id, { id: randomUUID() });
    const [a, b] = await Promise.all([
      ctx.agent.post('/api/money/transfers').send(body),
      ctx.agent.post('/api/money/transfers').send(body),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body).toEqual(b.body);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(2);
  });

  it('lets the id be used again once the transfer was deleted', async () => {
    const ctx = await setup();
    const { azn, usd } = await twoAccounts(ctx);
    const body = transferBody(azn.id, usd.id, { id: randomUUID() });
    const first = await ctx.agent.post('/api/money/transfers').send(body).expect(201);
    await ctx.agent.delete(`/api/money/transactions/${first.body.out.id}`).expect(204);
    await ctx.agent.post('/api/money/transfers').send(body).expect(201);
  });

  it('rejects an id that is not a uuid with 400', async () => {
    const ctx = await setup();
    const { azn, usd } = await twoAccounts(ctx);
    const res = await ctx.agent.post('/api/money/transfers').send(transferBody(azn.id, usd.id, { id: 'abc' }));
    expect(res.status).toBe(400);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });
});

describe('POST /api/money/crypto-moves', () => {
  it('records from_crypto as +169000 with no category', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent, { name: 'Wise USD', currency: 'USD', openingBalance: '0.00' });
    const res = await ctx.agent
      .post('/api/money/crypto-moves')
      .send({ accountId: account.id, direction: 'from_crypto', amount: '1690.00', date: TEST_TODAY, note: 'cash out' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      accountId: account.id,
      kind: 'from_crypto',
      amountMinor: 169000,
      currency: 'USD',
      categoryId: null,
      note: 'cash out',
      transferGroupId: null,
    });
    expect(await balanceOf(ctx.scope, account.id)).toBe(169000);
  });

  it('records to_crypto as a negative amount', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const res = await ctx.agent
      .post('/api/money/crypto-moves')
      .send({ accountId: account.id, direction: 'to_crypto', amount: '300.00', date: TEST_TODAY });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ kind: 'to_crypto', amountMinor: -30000, categoryId: null });
    expect(await balanceOf(ctx.scope, account.id)).toBe(150000 - 30000);
  });

  it('answers 409 account_archived and stores nothing for an archived account', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    await archive(ctx, account.id);
    const res = await ctx.agent
      .post('/api/money/crypto-moves')
      .send({ accountId: account.id, direction: 'to_crypto', amount: '1.00', date: TEST_TODAY });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('account_archived');
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });

  it('answers 404 for an unknown account', async () => {
    const ctx = await setup();
    const res = await ctx.agent
      .post('/api/money/crypto-moves')
      .send({ accountId: MISSING_ID, direction: 'to_crypto', amount: '1.00', date: TEST_TODAY });
    expect(res.status).toBe(404);
  });

  it.each([
    ['an unknown direction', { direction: 'sideways' }],
    ['a zero amount', { amount: '0' }],
    ['a negative amount', { amount: '-3.00' }],
    ['three decimals', { amount: '1.001' }],
    ['a bad date', { date: '2026-02-30' }],
    ['a bad account id', { accountId: '123' }],
  ])('rejects %s with 400', async (_name, extra) => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const res = await ctx.agent
      .post('/api/money/crypto-moves')
      .send({ accountId: account.id, direction: 'to_crypto', amount: '1.00', date: TEST_TODAY, ...extra });
    expect(res.status).toBe(400);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(0);
  });
});

describe('POST /api/money/crypto-moves with a client id', () => {
  const moveBody = (accountId: string, extra: Record<string, unknown> = {}) => ({
    accountId,
    direction: 'to_crypto',
    amount: '300.00',
    date: TEST_TODAY,
    ...extra,
  });

  it('uses the id as the transaction id', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const id = randomUUID();
    const res = await ctx.agent.post('/api/money/crypto-moves').send(moveBody(account.id, { id }));
    expect(res.status).toBe(201);
    expect(res.body.id).toBe(id);
  });

  it('answers 200 with the same row and creates nothing when the same body is posted again', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const body = moveBody(account.id, { id: randomUUID() });
    const first = await ctx.agent.post('/api/money/crypto-moves').send(body);
    const second = await ctx.agent.post('/api/money/crypto-moves').send(body);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(1);
    expect(await balanceOf(ctx.scope, account.id)).toBe(150000 - 30000);
  });

  it('answers 200 for a repeat even after the account was archived', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const body = moveBody(account.id, { id: randomUUID() });
    await ctx.agent.post('/api/money/crypto-moves').send(body).expect(201);
    await archive(ctx, account.id);
    await ctx.agent.post('/api/money/crypto-moves').send(body).expect(200);
  });

  it.each([
    ['another amount', { amount: '301.00' }],
    ['another direction', { direction: 'from_crypto' }],
    ['another date', { date: '2026-12-01' }],
    ['another note', { note: 'else' }],
  ])('answers 409 id_conflict and changes nothing when the same id comes with %s', async (_name, change) => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const body = moveBody(account.id, { id: randomUUID() });
    await ctx.agent.post('/api/money/crypto-moves').send(body).expect(201);
    const res = await ctx.agent.post('/api/money/crypto-moves').send({ ...body, ...change });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('id_conflict');
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(1);
  });

  it('answers 409 id_conflict when the id belongs to an expense', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const id = randomUUID();
    await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(account.id, await categoryId(ctx, 'Groceries'), { id }))
      .expect(201);
    const res = await ctx.agent.post('/api/money/crypto-moves').send(moveBody(account.id, { id }));
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('id_conflict');
  });

  it('creates one row when the same id is posted twice at the same time', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const body = moveBody(account.id, { id: randomUUID() });
    const [a, b] = await Promise.all([
      ctx.agent.post('/api/money/crypto-moves').send(body),
      ctx.agent.post('/api/money/crypto-moves').send(body),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(await ctx.deps.db.select().from(transactions)).toHaveLength(1);
  });

  it('rejects an id that is not a uuid with 400', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const res = await ctx.agent.post('/api/money/crypto-moves').send(moveBody(account.id, { id: 'abc' }));
    expect(res.status).toBe(400);
  });
});

describe('GET /api/money/transactions', () => {
  async function seedRows(ctx: Ctx) {
    const a = await createAccount(ctx.agent, { name: 'A' });
    const b = await createAccount(ctx.agent, { name: 'B', currency: 'USD', openingBalance: '0' });
    const groceries = await categoryId(ctx, 'Groceries');
    const transport = await categoryId(ctx, 'Transportation');
    const salary = await categoryId(ctx, 'Salary');
    const post = async (body: Record<string, unknown>) =>
      (await ctx.agent.post('/api/money/transactions').send(body).expect(201)).body;
    const rows = {
      novGroceries: await post({
        accountId: a.id,
        kind: 'expense',
        amount: '1.00',
        categoryId: groceries,
        date: '2026-11-30',
      }),
      decGroceriesA: await post({
        accountId: a.id,
        kind: 'expense',
        amount: '2.00',
        categoryId: groceries,
        date: '2026-12-01',
      }),
      decTransportA: await post({
        accountId: a.id,
        kind: 'expense',
        amount: '3.00',
        categoryId: transport,
        date: '2026-12-05',
      }),
      decGroceriesB: await post({
        accountId: b.id,
        kind: 'expense',
        amount: '4.00',
        categoryId: groceries,
        date: '2026-12-05',
      }),
      decSalaryA: await post({
        accountId: a.id,
        kind: 'income',
        amount: '5.00',
        categoryId: salary,
        date: '2026-12-31',
      }),
    };
    return { a, b, groceries, transport, salary, rows };
  }

  it('returns an empty list when nothing matches', async () => {
    const ctx = await setup();
    const res = await ctx.agent.get('/api/money/transactions?month=2026-12');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('sorts by date descending, then by creation time descending', async () => {
    const ctx = await setup();
    const { rows } = await seedRows(ctx);
    const res = await ctx.agent.get('/api/money/transactions');
    expect(res.body.map((row: { id: string }) => row.id)).toEqual([
      rows.decSalaryA.id,
      rows.decGroceriesB.id,
      rows.decTransportA.id,
      rows.decGroceriesA.id,
      rows.novGroceries.id,
    ]);
  });

  it('keeps 2026-11-30 out of December and 2026-12-31 in it', async () => {
    const ctx = await setup();
    const { rows } = await seedRows(ctx);
    const december = await ctx.agent.get('/api/money/transactions?month=2026-12');
    const ids = december.body.map((row: { id: string }) => row.id);
    expect(ids).toContain(rows.decSalaryA.id);
    expect(ids).not.toContain(rows.novGroceries.id);
    const november = await ctx.agent.get('/api/money/transactions?month=2026-11');
    expect(november.body.map((row: { id: string }) => row.id)).toEqual([rows.novGroceries.id]);
  });

  it('includes the last day of a leap-year February', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const groceries = await categoryId(ctx, 'Groceries');
    const post = (date: string) =>
      ctx.agent
        .post('/api/money/transactions')
        .send(expenseBody(account.id, groceries, { date }))
        .expect(201);
    await post('2028-02-29');
    await post('2028-03-01');
    const res = await ctx.agent.get('/api/money/transactions?month=2028-02');
    expect(res.body.map((row: { date: string }) => row.date)).toEqual(['2028-02-29']);
  });

  it('filters by account', async () => {
    const ctx = await setup();
    const { b, rows } = await seedRows(ctx);
    const res = await ctx.agent.get(`/api/money/transactions?accountId=${b.id}`);
    expect(res.body.map((row: { id: string }) => row.id)).toEqual([rows.decGroceriesB.id]);
  });

  it('filters by category', async () => {
    const ctx = await setup();
    const { transport, rows } = await seedRows(ctx);
    const res = await ctx.agent.get(`/api/money/transactions?categoryId=${transport}`);
    expect(res.body.map((row: { id: string }) => row.id)).toEqual([rows.decTransportA.id]);
  });

  it('filters by kind', async () => {
    const ctx = await setup();
    const { rows } = await seedRows(ctx);
    const res = await ctx.agent.get('/api/money/transactions?kind=income');
    expect(res.body.map((row: { id: string }) => row.id)).toEqual([rows.decSalaryA.id]);
  });

  it('combines month, account, category and kind', async () => {
    const ctx = await setup();
    const { a, groceries, rows } = await seedRows(ctx);
    const res = await ctx.agent.get(
      `/api/money/transactions?month=2026-12&accountId=${a.id}&categoryId=${groceries}&kind=expense`,
    );
    expect(res.body.map((row: { id: string }) => row.id)).toEqual([rows.decGroceriesA.id]);
    const none = await ctx.agent.get(`/api/money/transactions?month=2026-11&accountId=${a.id}&kind=income`);
    expect(none.body).toEqual([]);
  });

  it('adds displayMinor converted at each row own date when currency is given', async () => {
    const ctx = await setup();
    const usd = await createAccount(ctx.agent, { name: 'USD', currency: 'USD', openingBalance: '0' });
    const azn = await createAccount(ctx.agent, { name: 'AZN' });
    await ctx.deps.db.insert(fxRates).values([
      { date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 },
      { date: '2026-12-05', code: 'USD', aznPerUnit: 1.8 },
    ]);
    const groceries = await categoryId(ctx, 'Groceries');
    const post = (accountId: string, date: string) =>
      ctx.agent
        .post('/api/money/transactions')
        .send({ accountId, kind: 'expense', amount: '10.00', categoryId: groceries, date })
        .expect(201);
    await post(usd.id, '2026-12-02');
    await post(usd.id, '2026-12-06');
    await post(azn.id, '2026-12-02');

    const inAzn = await ctx.agent.get('/api/money/transactions?month=2026-12&currency=AZN');
    expect(inAzn.status).toBe(200);
    expect(
      inAzn.body.map((row: { date: string; accountId: string; displayMinor: number }) => [
        row.date,
        row.accountId === usd.id,
        row.displayMinor,
      ]),
    ).toEqual([
      ['2026-12-06', true, -1800],
      ['2026-12-02', false, -1000],
      ['2026-12-02', true, -1700],
    ]);

    const inUsd = await ctx.agent.get('/api/money/transactions?month=2026-12&currency=USD');
    const aznRow = inUsd.body.find((row: { accountId: string }) => row.accountId === azn.id);
    expect(aznRow.displayMinor).toBe(-588);
  });

  it('does not look up rates when no currency is given', async () => {
    const ctx = await setup();
    const usd = await createAccount(ctx.agent, { name: 'USD', currency: 'USD', openingBalance: '0' });
    await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(usd.id, await categoryId(ctx, 'Groceries')))
      .expect(201);
    const res = await ctx.agent.get('/api/money/transactions?month=2026-12');
    expect(res.status).toBe(200);
    expect(res.body[0]).not.toHaveProperty('displayMinor');
  });

  it('answers 503 rates_missing when a conversion needs a rate that is absent', async () => {
    const ctx = await setup();
    const usd = await createAccount(ctx.agent, { name: 'USD', currency: 'USD', openingBalance: '0' });
    await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(usd.id, await categoryId(ctx, 'Groceries')))
      .expect(201);
    const res = await ctx.agent.get('/api/money/transactions?currency=AZN');
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('rates_missing');
  });

  it('needs no rates for rows already in the display currency', async () => {
    const ctx = await setup();
    const azn = await createAccount(ctx.agent);
    await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(azn.id, await categoryId(ctx, 'Groceries')))
      .expect(201);
    const res = await ctx.agent.get('/api/money/transactions?currency=AZN');
    expect(res.status).toBe(200);
    expect(res.body[0].displayMinor).toBe(-1250);
  });

  it.each([
    ['a bad month', 'month=2026-13'],
    ['a month in another format', 'month=12/2026'],
    ['a bad account id', 'accountId=nope'],
    ['a bad category id', 'categoryId=nope'],
    ['an unknown kind', 'kind=gift'],
    ['an unsupported display currency', 'currency=EUR'],
  ])('rejects %s with 400', async (_name, query) => {
    const ctx = await setup();
    const res = await ctx.agent.get(`/api/money/transactions?${query}`);
    expect(res.status).toBe(400);
  });
});

describe('PATCH /api/money/transactions/:id', () => {
  async function createExpense(ctx: Ctx, extra: Record<string, unknown> = {}) {
    const account = await createAccount(ctx.agent);
    const groceries = await categoryId(ctx, 'Groceries');
    const res = await ctx.agent.post('/api/money/transactions').send(expenseBody(account.id, groceries, extra));
    expect(res.status).toBe(201);
    return { account, groceries, row: res.body };
  }

  it('keeps the expense sign when the amount changes', async () => {
    const ctx = await setup();
    const { row } = await createExpense(ctx);
    const res = await ctx.agent.patch(`/api/money/transactions/${row.id}`).send({ amount: '20.00' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: row.id, kind: 'expense', amountMinor: -2000 });
  });

  it('keeps the income sign when the amount changes', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const created = await ctx.agent.post('/api/money/transactions').send({
      accountId: account.id,
      kind: 'income',
      amount: '10',
      categoryId: await categoryId(ctx, 'Salary'),
      date: TEST_TODAY,
    });
    const res = await ctx.agent.patch(`/api/money/transactions/${created.body.id}`).send({ amount: '15.25' });
    expect(res.body.amountMinor).toBe(1525);
  });

  it('keeps the to_crypto sign and the from_crypto sign when the amount changes', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const out = await ctx.agent
      .post('/api/money/crypto-moves')
      .send({ accountId: account.id, direction: 'to_crypto', amount: '5', date: TEST_TODAY });
    const back = await ctx.agent
      .post('/api/money/crypto-moves')
      .send({ accountId: account.id, direction: 'from_crypto', amount: '5', date: TEST_TODAY });
    expect(
      (await ctx.agent.patch(`/api/money/transactions/${out.body.id}`).send({ amount: '7' })).body.amountMinor,
    ).toBe(-700);
    expect(
      (await ctx.agent.patch(`/api/money/transactions/${back.body.id}`).send({ amount: '8' })).body.amountMinor,
    ).toBe(800);
  });

  it('changes the date, the note and the category, and the balance follows', async () => {
    const ctx = await setup();
    const { account, row } = await createExpense(ctx);
    const transport = await categoryId(ctx, 'Transportation');
    const res = await ctx.agent
      .patch(`/api/money/transactions/${row.id}`)
      .send({ date: '2026-11-15', note: 'Bolt ride', categoryId: transport, amount: '3.00' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ date: '2026-11-15', note: 'Bolt ride', categoryId: transport, amountMinor: -300 });
    expect(await balanceOf(ctx.scope, account.id)).toBe(150000 - 300);
  });

  it('sets and clears the original amount and currency together', async () => {
    const ctx = await setup();
    const { row } = await createExpense(ctx);
    const set = await ctx.agent
      .patch(`/api/money/transactions/${row.id}`)
      .send({ originalAmount: '7.25', originalCurrency: 'EUR' });
    expect(set.body).toMatchObject({ originalAmountMinor: 725, originalCurrency: 'EUR' });
    const cleared = await ctx.agent
      .patch(`/api/money/transactions/${row.id}`)
      .send({ originalAmount: null, originalCurrency: null });
    expect(cleared.body).toMatchObject({ originalAmountMinor: null, originalCurrency: null });
  });

  it('rejects an original amount without its currency', async () => {
    const ctx = await setup();
    const { row } = await createExpense(ctx);
    const res = await ctx.agent.patch(`/api/money/transactions/${row.id}`).send({ originalAmount: '7.25' });
    expect(res.status).toBe(400);
  });

  it('returns the current row for an empty patch', async () => {
    const ctx = await setup();
    const { row } = await createExpense(ctx);
    const res = await ctx.agent.patch(`/api/money/transactions/${row.id}`).send({});
    expect(res.status).toBe(200);
    expect(res.body).toEqual(row);
  });

  it('rejects a category of the wrong kind and an unknown category', async () => {
    const ctx = await setup();
    const { row } = await createExpense(ctx);
    const wrong = await ctx.agent
      .patch(`/api/money/transactions/${row.id}`)
      .send({ categoryId: await categoryId(ctx, 'Salary') });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toBe('category_kind_mismatch');
    const system = await ctx.agent
      .patch(`/api/money/transactions/${row.id}`)
      .send({ categoryId: await getUnrecordedId(ctx.scope) });
    expect(system.status).toBe(400);
    const unknown = await ctx.agent.patch(`/api/money/transactions/${row.id}`).send({ categoryId: MISSING_ID });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error).toBe('unknown_category');
    expect((await ctx.deps.db.select().from(transactions))[0]?.categoryId).toBe(row.categoryId);
  });

  it('refuses to edit a transfer', async () => {
    const ctx = await setup();
    const a = await createAccount(ctx.agent, { name: 'A' });
    const b = await createAccount(ctx.agent, { name: 'B' });
    const transfer = await ctx.agent
      .post('/api/money/transfers')
      .send({ fromAccountId: a.id, toAccountId: b.id, amountOut: '10', amountIn: '10', date: TEST_TODAY });
    for (const side of [transfer.body.out, transfer.body.in]) {
      const res = await ctx.agent.patch(`/api/money/transactions/${side.id}`).send({ note: 'x' });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('edit_transfer');
    }
  });

  it('changes the amount and the note of a correction and keeps its sign (the shared schema takes positive amounts only)', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const down = await ctx.agent
      .post(`/api/money/accounts/${account.id}/set-balance`)
      .send({ balance: '1400.00', date: TEST_TODAY });
    const up = await ctx.agent
      .post(`/api/money/accounts/${account.id}/set-balance`)
      .send({ balance: '1450.00', date: TEST_TODAY });
    expect(down.body.correction.amountMinor).toBe(-10000);
    expect(up.body.correction.amountMinor).toBe(5000);

    const patchedDown = await ctx.agent
      .patch(`/api/money/transactions/${down.body.correction.id}`)
      .send({ amount: '120.00', note: 'recount' });
    expect(patchedDown.status).toBe(200);
    expect(patchedDown.body).toMatchObject({ kind: 'correction', amountMinor: -12000, note: 'recount' });
    const patchedUp = await ctx.agent
      .patch(`/api/money/transactions/${up.body.correction.id}`)
      .send({ amount: '60.00' });
    expect(patchedUp.body.amountMinor).toBe(6000);

    const negative = await ctx.agent
      .patch(`/api/money/transactions/${down.body.correction.id}`)
      .send({ amount: '-120.00' });
    expect(negative.status).toBe(400);
  });

  it('refuses to give a correction a category', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const fixed = await ctx.agent
      .post(`/api/money/accounts/${account.id}/set-balance`)
      .send({ balance: '10.00', date: TEST_TODAY });
    const res = await ctx.agent
      .patch(`/api/money/transactions/${fixed.body.correction.id}`)
      .send({ categoryId: await categoryId(ctx, 'Groceries') });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('category_kind_mismatch');
  });

  it('refuses to give a crypto move a category', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const move = await ctx.agent
      .post('/api/money/crypto-moves')
      .send({ accountId: account.id, direction: 'to_crypto', amount: '5', date: TEST_TODAY });
    const res = await ctx.agent
      .patch(`/api/money/transactions/${move.body.id}`)
      .send({ categoryId: await categoryId(ctx, 'Groceries') });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('category_kind_mismatch');
  });

  it('allows editing and deleting an expense that was created for a bill', async () => {
    const ctx = await setup();
    const { row } = await createExpense(ctx);
    const [bill] = await ctx.deps.db
      .insert(bills)
      .values({
        userId: ctx.scope.userId,
        name: 'Internet',
        amountMinor: 1250,
        currency: 'AZN',
        categoryId: row.categoryId,
        cadence: 'monthly',
        dueDay: 5,
      })
      .returning();
    await ctx.deps.db
      .update(transactions)
      .set({ billId: bill!.id, billMonth: '2026-12' })
      .where(eq(transactions.id, row.id));
    const patched = await ctx.agent.patch(`/api/money/transactions/${row.id}`).send({ amount: '14.00' });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ amountMinor: -1400, billId: bill!.id, billMonth: '2026-12' });
    await ctx.agent.delete(`/api/money/transactions/${row.id}`).expect(204);
  });

  it.each([
    ['a zero amount', { amount: '0' }],
    ['a negative amount', { amount: '-1.00' }],
    ['three decimals', { amount: '1.005' }],
    ['a bad date', { date: '2026-00-10' }],
    ['a bad category id', { categoryId: 'nope' }],
    ['a note over 500 characters', { note: 'x'.repeat(501) }],
    ['a non-string amount', { amount: 5 }],
  ])('rejects %s with 400 and changes nothing', async (_name, body) => {
    const ctx = await setup();
    const { row } = await createExpense(ctx);
    const res = await ctx.agent.patch(`/api/money/transactions/${row.id}`).send(body);
    expect(res.status).toBe(400);
    expect((await ctx.agent.get('/api/money/transactions')).body[0]).toEqual(row);
  });

  it('answers 404 for an unknown id and 400 for an id that is not a uuid', async () => {
    const ctx = await setup();
    const missing = await ctx.agent.patch(`/api/money/transactions/${MISSING_ID}`).send({ note: 'x' });
    expect(missing.status).toBe(404);
    expect(missing.body.error).toBe('not_found');
    const bad = await ctx.agent.patch('/api/money/transactions/not-a-uuid').send({ note: 'x' });
    expect(bad.status).toBe(400);
  });
});

describe('DELETE /api/money/transactions/:id', () => {
  it('deletes the row and the balance follows', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const created = await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(account.id, await categoryId(ctx, 'Groceries')));
    const res = await ctx.agent.delete(`/api/money/transactions/${created.body.id}`);
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect((await ctx.agent.get('/api/money/transactions')).body).toEqual([]);
    expect(await balanceOf(ctx.scope, account.id)).toBe(150000);
  });

  it('leaves unrelated rows alone', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const groceries = await categoryId(ctx, 'Groceries');
    const keep = await ctx.agent.post('/api/money/transactions').send(expenseBody(account.id, groceries));
    const drop = await ctx.agent.post('/api/money/transactions').send(expenseBody(account.id, groceries));
    await ctx.agent.delete(`/api/money/transactions/${drop.body.id}`).expect(204);
    const left = await ctx.deps.db.select().from(transactions);
    expect(left.map((row) => row.id)).toEqual([keep.body.id]);
  });

  it('answers 404 the second time', async () => {
    const ctx = await setup();
    const account = await createAccount(ctx.agent);
    const created = await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(account.id, await categoryId(ctx, 'Groceries')));
    await ctx.agent.delete(`/api/money/transactions/${created.body.id}`).expect(204);
    await ctx.agent.delete(`/api/money/transactions/${created.body.id}`).expect(404);
  });

  it('answers 404 for an unknown id and 400 for an id that is not a uuid', async () => {
    const ctx = await setup();
    const missing = await ctx.agent.delete(`/api/money/transactions/${MISSING_ID}`);
    expect(missing.status).toBe(404);
    expect(missing.body.error).toBe('not_found');
    await ctx.agent.delete('/api/money/transactions/not-a-uuid').expect(400);
  });
});

describe('balances', () => {
  it('match balanceOf after an expense, a transfer and a crypto move', async () => {
    const ctx = await setup();
    const azn = await createAccount(ctx.agent, { name: 'AZN', openingBalance: '1000.00' });
    const usd = await createAccount(ctx.agent, { name: 'USD', currency: 'USD', openingBalance: '50.00' });
    await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(azn.id, await categoryId(ctx, 'Groceries'), { amount: '12.50' }))
      .expect(201);
    await ctx.agent
      .post('/api/money/transfers')
      .send({ fromAccountId: azn.id, toAccountId: usd.id, amountOut: '170.00', amountIn: '100.00', date: TEST_TODAY })
      .expect(201);
    await ctx.agent
      .post('/api/money/crypto-moves')
      .send({ accountId: usd.id, direction: 'from_crypto', amount: '25.00', date: TEST_TODAY })
      .expect(201);

    expect(await balanceOf(ctx.scope, azn.id)).toBe(100000 - 1250 - 17000);
    expect(await balanceOf(ctx.scope, usd.id)).toBe(5000 + 10000 + 2500);
    const list = await ctx.agent.get('/api/money/accounts');
    expect(list.body.map((a: { balanceMinor: number }) => a.balanceMinor)).toEqual([81750, 17500]);
  });
});

describe('wallet accounts', () => {
  const INCOME_ONLY = { error: 'wallet_income_only', details: 'Only income can be recorded against a wallet.' };
  const NOT_MANUAL = { error: 'not_a_manual_account', details: 'Pick a bank or cash account.' };

  async function walletSetup() {
    const ctx = await setup();
    const walletId = await seedWallet(ctx.deps.db, {
      tokens: [{ token: 'usdc', symbol: 'USDC', valueUsdMinor: 10000 }],
    });
    return { ctx, walletId, bank: await createAccount(ctx.agent) };
  }

  it('takes income, and the wallet value does not move', async () => {
    const { ctx, walletId } = await walletSetup();
    const res = await ctx.agent.post('/api/money/transactions').send({
      accountId: walletId,
      kind: 'income',
      amount: '250.00',
      categoryId: await categoryId(ctx, 'Crypto income'),
      date: TEST_TODAY,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ accountId: walletId, kind: 'income', amountMinor: 25000, currency: 'USD' });
    expect(await cryptoUsdMinor(ctx.scope)).toBe(10000);
    expect((await ctx.agent.get(`/api/crypto/wallets/${walletId}`)).body.wallet.valueMinor).toBe(10000);
  });

  it('lets an income on a wallet be edited and deleted, and an archived wallet refuses new income', async () => {
    const { ctx, walletId } = await walletSetup();
    const created = await ctx.agent.post('/api/money/transactions').send({
      accountId: walletId,
      kind: 'income',
      amount: '250.00',
      categoryId: await categoryId(ctx, 'Crypto income'),
      date: TEST_TODAY,
    });
    const patched = await ctx.agent
      .patch(`/api/money/transactions/${created.body.id}`)
      .send({ amount: '300.00', note: 'airdrop' });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ amountMinor: 30000, note: 'airdrop' });
    expect((await ctx.agent.delete(`/api/money/transactions/${created.body.id}`)).status).toBe(204);

    await archive(ctx, walletId);
    const again = await ctx.agent.post('/api/money/transactions').send({
      accountId: walletId,
      kind: 'income',
      amount: '1.00',
      categoryId: await categoryId(ctx, 'Crypto income'),
      date: TEST_TODAY,
    });
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('account_archived');
  });

  it('refuses an expense with 400 wallet_income_only and stores nothing', async () => {
    const { ctx, walletId } = await walletSetup();
    const res = await ctx.agent
      .post('/api/money/transactions')
      .send(expenseBody(walletId, await categoryId(ctx, 'Groceries')));
    expect(res.status).toBe(400);
    expect(res.body).toEqual(INCOME_ONLY);
    expect(await ctx.deps.db.select().from(transactions)).toEqual([]);
  });

  it('refuses a transfer in either direction with 400 not_a_manual_account and stores nothing', async () => {
    const { ctx, walletId, bank } = await walletSetup();
    for (const [fromAccountId, toAccountId] of [
      [bank.id, walletId],
      [walletId, bank.id],
    ]) {
      const res = await ctx.agent
        .post('/api/money/transfers')
        .send({ fromAccountId, toAccountId, amountOut: '10', amountIn: '10', date: TEST_TODAY });
      expect(res.status).toBe(400);
      expect(res.body).toEqual(NOT_MANUAL);
    }
    expect(await ctx.deps.db.select().from(transactions)).toEqual([]);
  });

  it('refuses a move to or from crypto with 400 not_a_manual_account and stores nothing', async () => {
    const { ctx, walletId } = await walletSetup();
    for (const direction of ['to_crypto', 'from_crypto']) {
      const res = await ctx.agent
        .post('/api/money/crypto-moves')
        .send({ accountId: walletId, direction, amount: '10.00', date: TEST_TODAY });
      expect(res.status).toBe(400);
      expect(res.body).toEqual(NOT_MANUAL);
    }
    expect(await ctx.deps.db.select().from(transactions)).toEqual([]);
  });
});

describe('authentication', () => {
  const id = MISSING_ID;
  const routes: [string, string][] = [
    ['get', '/api/money/transactions'],
    ['post', '/api/money/transactions'],
    ['patch', `/api/money/transactions/${id}`],
    ['delete', `/api/money/transactions/${id}`],
    ['post', '/api/money/transfers'],
    ['post', '/api/money/crypto-moves'],
  ];

  it.each(routes)('answers 401 to %s %s without a session', async (verb, path) => {
    const deps = await testDeps();
    const app = createApp(deps, testModules());
    const agent = request(app) as unknown as Record<string, (path: string) => request.Test>;
    const res = await agent[verb]!(path).send({});
    expect(res.status).toBe(401);
  });
});
