import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './support/app';
import { fxRates, tokenModes, tradingReviews, users } from './support/schema';
import { loggedInAgent, resetDb, TEST_EMAIL, testDeps } from './helpers';
import { fakeBucket, PNG } from './support/bucket';
import { SOL_ADDRESS } from './wallet-fixtures';

// User A owns one of everything; user B must not be able to see, change or point at any of it. A request B makes with
// one of A's ids must answer exactly what the same request answers with an id nobody has.

type Agent = request.Agent;
type Method = 'get' | 'patch' | 'delete' | 'post' | 'put';

const TODAY = '2026-12-08';
const MONTH = '2026-12';
const WEEK = '2026-W50';
const SETUP = {
  inputs: {
    side: 'long',
    riskMode: 'usdt',
    risk: '30',
    slMode: 'pct',
    sl: '2,01',
    tpMode: 'r',
    tp: '3',
    symbol: 'ONLYASETUP',
    entry: '',
    leverage: '10',
  },
  costs: {
    balance: '',
    makerFee: '0.02',
    takerFee: '0.05',
    entryOrder: 'market',
    tpOrder: 'market',
    bnbDiscount: false,
    fitFees: false,
    mmr: '0.5',
  },
};
let a: Agent;
let b: Agent;
const ids: Record<string, string> = {};

async function ok<T = Record<string, unknown>>(res: Promise<request.Response>, status = [200, 201, 204]): Promise<T> {
  const done = await res;
  if (!status.includes(done.status)) throw new Error(`${done.status} ${JSON.stringify(done.body)}`);
  return done.body as T;
}

const idOf = (body: unknown): string => (body as { id: string }).id;

beforeAll(async () => {
  const deps = await testDeps({ fetchImpl: fakeBucket().fetchImpl });
  await resetDb(deps.db);
  await deps.db.insert(fxRates).values({ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 });
  const app = createApp(deps);
  a = await loggedInAgent(app);
  b = await loggedInAgent(app, 'b@test.local');

  const categories = await ok<{ id: string; name: string; kind: string }[]>(a.get('/api/money/categories'));
  const groceries = categories.find((c) => c.name === 'Groceries')!.id;
  ids.category = idOf(await ok(a.post('/api/money/categories').send({ name: 'Only A', kind: 'expense' })));
  ids.account = idOf(
    await ok(
      a.post('/api/money/accounts').send({ name: 'A cash', type: 'cash', currency: 'AZN', openingBalance: '100.00' }),
    ),
  );
  ids.other = idOf(
    await ok(
      a.post('/api/money/accounts').send({ name: 'A bank', type: 'bank', currency: 'AZN', openingBalance: '0.00' }),
    ),
  );
  ids.transaction = idOf(
    await ok(
      a.post('/api/money/transactions').send({
        accountId: ids.account,
        kind: 'expense',
        amount: '5.00',
        categoryId: groceries,
        date: TODAY,
      }),
    ),
  );
  await ok(
    a.post('/api/money/transfers').send({
      fromAccountId: ids.account,
      toAccountId: ids.other,
      amountOut: '10.00',
      amountIn: '10.00',
      date: TODAY,
    }),
  );
  ids.bill = idOf(
    await ok(
      a.post('/api/expenses/bills').send({
        name: 'Internet',
        amount: '30.00',
        currency: 'AZN',
        categoryId: groceries,
        schedule: { kind: 'monthly', day: 20 },
      }),
    ),
  );
  const oneOff = await ok(
    a.post(`/api/expenses/months/${MONTH}/bills`).send({
      name: 'Repair',
      amount: '50.00',
      currency: 'AZN',
      categoryId: groceries,
      dueDate: '2026-12-21',
    }),
  );
  ids.monthBill = idOf(oneOff);
  await ok(a.put(`/api/expenses/months/${MONTH}/note`).send({ body: 'A month note' }));
  const template = await ok<{ id: string; items: { id: string }[] }>(
    a.post('/api/checklist/templates').send({ name: 'Morning', schedule: { kind: 'daily' }, items: ['Stretch'] }),
  );
  ids.template = template.id;
  ids.templateItem = template.items[0]!.id;
  ids.dayItem = idOf(await ok(a.post(`/api/checklist/days/${TODAY}/items`).send({ text: 'A todo' })));
  await ok(a.put(`/api/checklist/days/${TODAY}/note`).send({ body: 'A day note' }));
  ids.goal = idOf(await ok(a.post('/api/goals').send({ kind: 'week', period: WEEK, title: 'A goal' })));
  ids.trade = idOf(
    await ok(a.post('/api/trading/trades').send({ date: TODAY, symbol: 'ONLYACOIN', side: 'long', pnl: '77.31' })),
  );
  ids.tradeImage = idOf(await ok(a.put(`/api/trading/images/${randomUUID()}`).type('png').send(PNG)));
  ids.freeImage = idOf(await ok(a.put(`/api/trading/images/${randomUUID()}`).type('png').send(PNG)));
  await ok(a.patch(`/api/trading/trades/${ids.trade}`).send({ imageIds: [ids.tradeImage] }));
  await ok(a.put(`/api/trading/days/${TODAY}/note`).send({ body: 'A trading note' }));
  await ok(a.put('/api/trading/plan').send({ capital: '1000', monthTarget: '500', dayLossLimit: null, dayRiskPercent: '10' }));
  ids.setup = idOf(await ok(a.post('/api/trading/setups').send(SETUP)));
  const [owner] = await deps.db.select({ id: users.id }).from(users).where(eq(users.email, TEST_EMAIL));
  const point = { title: 'Only A’s point', detail: 'd', reason: 'r', trades: [ids.trade] };
  await deps.db.insert(tradingReviews).values({
    userId: owner!.id,
    kind: 'month',
    period: MONTH,
    body: { headline: 'Only A’s review', working: [point], losing: [], rules: [], results: 1 },
    basis: 'before',
  });
  ids.wallet = idOf(
    await ok(a.post('/api/crypto/wallets').send({ label: 'A wallet', family: 'solana', address: SOL_ADDRESS })),
  );
  await ok(a.put('/api/crypto/token-modes').send({ chain: 'solana', token: 'TOKEN', mode: 'shown' }), [200, 204]);
}, 60_000);

/** B's request with A's id answers exactly like the same request with an id nobody has. */
async function expectUnknown(
  method: Method,
  path: (id: string) => string,
  id: string,
  body?: object | ((id: string) => object),
) {
  const send = (target: string) => {
    const req = b[method](path(target));
    return body === undefined ? req : req.send(typeof body === 'function' ? body(target) : body);
  };
  const withA = await send(id);
  const withNobody = await send(randomUUID());
  expect([path(':id'), withA.status, withA.body]).toEqual([path(':id'), withNobody.status, withNobody.body]);
  expect(withA.status).toBeGreaterThanOrEqual(400);
}

describe('another user’s ids read as unknown', () => {
  it('money', async () => {
    await expectUnknown('patch', (id) => `/api/money/accounts/${id}`, ids.account!, { name: 'Mine now' });
    await expectUnknown('post', (id) => `/api/money/accounts/${id}/set-balance`, ids.account!, {
      balance: '1.00',
      date: TODAY,
    });
    await expectUnknown('delete', (id) => `/api/money/accounts/${id}`, ids.other!);
    await expectUnknown('patch', (id) => `/api/money/categories/${id}`, ids.category!, { name: 'Mine now' });
    await expectUnknown('get', (id) => `/api/money/categories/${id}/usage`, ids.category!);
    await expectUnknown('patch', (id) => `/api/money/transactions/${id}`, ids.transaction!, { note: 'Mine now' });
    await expectUnknown('delete', (id) => `/api/money/transactions/${id}`, ids.transaction!);
  });

  it('expenses', async () => {
    await expectUnknown('get', (id) => `/api/expenses/bills/${id}`, ids.bill!);
    await expectUnknown('patch', (id) => `/api/expenses/bills/${id}`, ids.bill!, { name: 'Mine now' });
    await expectUnknown('delete', (id) => `/api/expenses/month-bills/${id}`, ids.monthBill!);
    await expectUnknown('delete', (id) => `/api/expenses/month-bills/${id}/pay`, ids.monthBill!);
  });

  it('checklist', async () => {
    await expectUnknown('get', (id) => `/api/checklist/templates/${id}`, ids.template!);
    await expectUnknown('patch', (id) => `/api/checklist/templates/${id}`, ids.template!, { name: 'Mine now' });
    await expectUnknown('post', (id) => `/api/checklist/templates/${id}/items`, ids.template!, { text: 'Sneak' });
    await expectUnknown('patch', (id) => `/api/checklist/template-items/${id}`, ids.templateItem!, { text: 'Mine' });
    await expectUnknown('patch', (id) => `/api/checklist/day-items/${id}`, ids.dayItem!, { done: true });
    await expectUnknown('delete', (id) => `/api/checklist/day-items/${id}`, ids.dayItem!);
    await expectUnknown(
      'post',
      () => `/api/checklist/days/${TODAY}/fill`,
      ids.template!,
      (id) => ({ templateId: id }),
    );
    await expectUnknown('delete', (id) => `/api/checklist/template-items/${id}`, ids.templateItem!);
    await expectUnknown('delete', (id) => `/api/checklist/templates/${id}`, ids.template!);
  });

  it('goals', async () => {
    await expectUnknown('patch', (id) => `/api/goals/${id}`, ids.goal!, { title: 'Mine now' });
    await expectUnknown('post', (id) => `/api/goals/${id}/move`, ids.goal!);
  });

  it('trading', async () => {
    await expectUnknown('patch', (id) => `/api/trading/trades/${id}`, ids.trade!, { note: 'Mine now' });
    await expectUnknown('delete', (id) => `/api/trading/trades/${id}`, ids.trade!);
    await expectUnknown('get', (id) => `/api/trading/images/${id}`, ids.tradeImage!);
    await expectUnknown('delete', (id) => `/api/trading/setups/${id}`, ids.setup!);
    await ok(b.delete('/api/trading/setups'), [204]);
    expect(await ok<{ id: string }[]>(a.get('/api/trading/setups'))).toMatchObject([{ id: ids.setup, ...SETUP }]);
    const review = `/api/trading/reviews?kind=month&period=${MONTH}&currency=USD`;
    expect(await ok(a.get(review))).toMatchObject({
      review: { outdated: true, working: [{ netMinor: 77_31, trades: [{ id: ids.trade }] }] },
    });
    expect(await ok(b.get(review))).toMatchObject({ summary: { results: 0 }, review: null });
    for (const image of [ids.tradeImage, ids.freeImage, randomUUID()]) {
      const taken = await b.post('/api/trading/trades').send({ date: TODAY, pnl: '1', imageIds: [image] });
      expect([taken.status, taken.body]).toEqual([400, { error: 'unknown_image' }]);
    }
    const over = await b.put(`/api/trading/images/${ids.freeImage}`).type('png').send(PNG);
    expect([over.status, over.body]).toEqual([409, { error: 'id_conflict' }]);
  });

  it('crypto', async () => {
    await expectUnknown('get', (id) => `/api/crypto/wallets/${id}`, ids.wallet!);
    await expectUnknown('get', (id) => `/api/crypto/wallets/${id}/insights?currency=USD`, ids.wallet!);
    await expectUnknown('patch', (id) => `/api/crypto/wallets/${id}`, ids.wallet!, { label: 'Mine now' });
    await expectUnknown('post', (id) => `/api/crypto/wallets/${id}/refresh`, ids.wallet!);
    await expectUnknown('delete', (id) => `/api/crypto/wallets/${id}`, ids.wallet!);
  });
});

describe('another user’s rows never show up', () => {
  it('in any list, day, month or Home tile', async () => {
    const seen = JSON.stringify([
      await ok(b.get('/api/money/accounts')),
      await ok(b.get('/api/money/accounts?all=1')),
      await ok(b.get('/api/money/transactions')),
      await ok(b.get('/api/money/categories')),
      await ok(b.get('/api/expenses/bills?all=1')),
      await ok(b.get(`/api/expenses/months/${MONTH}`)),
      await ok(b.get('/api/checklist/templates?all=1')),
      await ok(b.get(`/api/checklist/days/${TODAY}`)),
      await ok(b.get('/api/checklist/stats?kind=year')),
      await ok(b.get(`/api/goals?kind=week&period=${WEEK}&all=1`)),
      await ok(b.get(`/api/trading/months/${MONTH}?currency=USD`)),
      await ok(b.get('/api/trading/stats?kind=all&currency=USD')),
      await ok(b.get('/api/trading/setups')),
      await ok(b.get('/api/crypto/wallets')),
      await ok(b.get('/api/home?currency=USD')),
    ]);
    for (const [name, id] of Object.entries(ids)) expect([name, seen.includes(id)]).toEqual([name, false]);
    for (const text of [
      'Only A',
      'A cash',
      'Internet',
      'Repair',
      'A month note',
      'Morning',
      'Stretch',
      'A todo',
      'A day note',
      'A goal',
      'ONLYACOIN',
      'ONLYASETUP',
      '7731',
      '50000',
      'A trading note',
    ]) {
      expect([text, seen.includes(text)]).toEqual([text, false]);
    }
    const home = await ok<{ tiles: Record<string, { ok: boolean; data: Record<string, unknown> }> }>(
      b.get('/api/home?currency=USD'),
    );
    expect(home.tiles['money-net-worth']).toMatchObject({ ok: true, data: { totalMinor: 0 } });
    expect(home.tiles['expenses-bills']).toMatchObject({ ok: true, data: { total: 0 } });
  });
});

describe('another user’s ids can’t be pointed at', () => {
  async function bIds() {
    const categories = await ok<{ id: string; name: string }[]>(b.get('/api/money/categories'));
    const account = idOf(
      await ok(
        b.post('/api/money/accounts').send({ name: 'B cash', type: 'cash', currency: 'AZN', openingBalance: '0' }),
      ),
    );
    return { account, category: categories.find((c) => c.name === 'Groceries')!.id };
  }

  it('in an expense, a transfer or a bill, and A’s balances stay put', async () => {
    const mine = await bIds();
    const expense = (accountId: string, categoryId: string) => ({
      accountId,
      categoryId,
      kind: 'expense',
      amount: '1.00',
      date: TODAY,
    });
    await expectUnknown(
      'post',
      () => '/api/money/transactions',
      ids.account!,
      (id) => expense(id, mine.category),
    );
    const withA = await b.post('/api/money/transactions').send(expense(mine.account, ids.category!));
    const withNobody = await b.post('/api/money/transactions').send(expense(mine.account, randomUUID()));
    expect([withA.status, withA.body]).toEqual([withNobody.status, withNobody.body]);

    const transfer = (toAccountId: string) => ({
      fromAccountId: mine.account,
      toAccountId,
      amountOut: '1.00',
      amountIn: '1.00',
      date: TODAY,
    });
    const toA = await b.post('/api/money/transfers').send(transfer(ids.account!));
    const toNobody = await b.post('/api/money/transfers').send(transfer(randomUUID()));
    expect([toA.status, toA.body]).toEqual([toNobody.status, toNobody.body]);

    const bill = (categoryId: string) => ({
      name: 'Sneaky',
      amount: '1.00',
      currency: 'AZN',
      categoryId,
      schedule: { kind: 'monthly', day: 3 },
    });
    const billA = await b.post('/api/expenses/bills').send(bill(ids.category!));
    const billNobody = await b.post('/api/expenses/bills').send(bill(randomUUID()));
    expect([billA.status, billA.body]).toEqual([billNobody.status, billNobody.body]);

    const accounts = await ok<{ id: string; balanceMinor: number }[]>(a.get('/api/money/accounts'));
    expect(accounts.find((x) => x.id === ids.account)?.balanceMinor).toBe(10000 - 500 - 1000);
    expect(accounts.find((x) => x.id === ids.other)?.balanceMinor).toBe(1000);
  });

  it('as a client id: reusing another user’s id is 409 id_conflict, never their row', async () => {
    const mine = await bIds();
    const goal = await b.post('/api/goals').send({ id: ids.goal, kind: 'week', period: WEEK, title: 'A goal' });
    expect([goal.status, goal.body]).toEqual([409, { error: 'id_conflict' }]);
    const trade = await b.post('/api/trading/trades').send({ id: ids.trade, date: TODAY, pnl: '1.00' });
    expect([trade.status, trade.body]).toEqual([409, { error: 'id_conflict' }]);
    const setup = await b.post('/api/trading/setups').send({ id: ids.setup, ...SETUP });
    expect([setup.status, setup.body]).toEqual([409, { error: 'id_conflict' }]);
    const tx = await b.post('/api/money/transactions').send({
      id: ids.transaction,
      accountId: mine.account,
      categoryId: mine.category,
      kind: 'expense',
      amount: '5.00',
      date: TODAY,
    });
    expect([tx.status, tx.body]).toEqual([409, { error: 'id_conflict' }]);
  });
});

describe('what two users may share', () => {
  it('lets B add the same wallet address, and keeps each one’s hidden tokens apart', async () => {
    expect(
      (await b.post('/api/crypto/wallets').send({ label: 'B wallet', family: 'solana', address: SOL_ADDRESS })).status,
    ).toBe(201);
    await ok(b.put('/api/crypto/token-modes').send({ chain: 'solana', token: 'TOKEN', mode: 'hidden' }), [200, 204]);
    const { db } = await testDeps();
    const [owner] = await db.select({ id: users.id }).from(users).where(eq(users.email, TEST_EMAIL));
    const modes = await db.select({ mode: tokenModes.mode }).from(tokenModes).where(eq(tokenModes.userId, owner!.id));
    expect(modes).toEqual([{ mode: 'shown' }]);
  });
});
