import { eq } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { balanceOf } from '../src/modules/money/accounts/service';
import { createApp } from '../src/app';
import { accounts, fxRates, transactions } from '../src/db/schema';
import { getUnrecordedId } from '../src/modules/money/seed';
import { loggedInAgent, resetDb, seedAll, TEST_TODAY, testDeps, testModules, testScope } from './helpers';
import { seedWallet } from './wallet-fixtures';

const MISSING_ID = '00000000-0000-4000-8000-000000000000';

async function setup() {
  const deps = await testDeps();
  const app = createApp(deps, testModules());
  return { deps, app, agent: await loggedInAgent(app), scope: await testScope() };
}

type Agent = Awaited<ReturnType<typeof setup>>['agent'];

async function createAccount(
  agent: Agent,
  body: Record<string, unknown> = {},
): Promise<{ id: string; [key: string]: unknown }> {
  const res = await agent
    .post('/api/money/accounts')
    .send({ name: 'Kapital AZN', type: 'bank', currency: 'AZN', openingBalance: '1500.00', ...body });
  expect(res.status).toBe(201);
  return res.body;
}

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
  await seedAll();
});

describe('POST /api/money/accounts', () => {
  it('creates an account with its opening balance and opens it today', async () => {
    const { deps, agent } = await setup();
    const res = await agent
      .post('/api/money/accounts')
      .send({ name: 'Kapital AZN', type: 'bank', currency: 'AZN', openingBalance: '1500.00' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      name: 'Kapital AZN',
      type: 'bank',
      currency: 'AZN',
      balanceMinor: 150000,
      archived: false,
    });
    const [row] = await deps.db.select().from(accounts).where(eq(accounts.id, res.body.id));
    expect(row?.openedOn).toBe(TEST_TODAY);
    expect(row?.openingBalanceMinor).toBe(150000);
  });

  it('allows a negative opening balance', async () => {
    const { agent } = await setup();
    const account = await createAccount(agent, { name: 'Credit card', openingBalance: '-20.00' });
    expect(account.balanceMinor).toBe(-2000);
  });

  it('rejects an unknown currency', async () => {
    const { agent } = await setup();
    const res = await agent
      .post('/api/money/accounts')
      .send({ name: 'X', type: 'bank', currency: 'XYZ', openingBalance: '1.00' });
    expect(res.status).toBe(400);
  });

  it('rejects an account type other than bank or cash', async () => {
    const { agent } = await setup();
    const res = await agent
      .post('/api/money/accounts')
      .send({ name: 'X', type: 'crypto', currency: 'AZN', openingBalance: '1.00' });
    expect(res.status).toBe(400);
  });

  it('rejects a missing name', async () => {
    const { agent } = await setup();
    const res = await agent.post('/api/money/accounts').send({ type: 'bank', currency: 'AZN', openingBalance: '1.00' });
    expect(res.status).toBe(400);
  });

  it('rejects a name longer than the shared maximum', async () => {
    const { agent } = await setup();
    const res = await agent
      .post('/api/money/accounts')
      .send({ name: 'x'.repeat(61), type: 'bank', currency: 'AZN', openingBalance: '1.00' });
    expect(res.status).toBe(400);
  });

  it('rejects an opening balance with 3 decimals', async () => {
    const { agent } = await setup();
    const res = await agent
      .post('/api/money/accounts')
      .send({ name: 'X', type: 'bank', currency: 'AZN', openingBalance: '1.005' });
    expect(res.status).toBe(400);
  });

  it('rejects an opening balance too large to store', async () => {
    const { agent } = await setup();
    const res = await agent
      .post('/api/money/accounts')
      .send({ name: 'X', type: 'bank', currency: 'AZN', openingBalance: '99999999999999999.00' });
    expect(res.status).toBe(400);
  });
});

describe('balance', () => {
  it('is the opening balance plus every transaction', async () => {
    const { deps, agent, scope } = await setup();
    const account = await createAccount(agent);
    const categoryId = await getUnrecordedId(scope);
    await deps.db.insert(transactions).values([
      {
        userId: scope.userId,
        accountId: account.id,
        kind: 'expense',
        amountMinor: -2000,
        categoryId,
        date: TEST_TODAY,
      },
      { userId: scope.userId, accountId: account.id, kind: 'income', amountMinor: 5000, categoryId, date: TEST_TODAY },
    ]);
    expect(await balanceOf(scope, account.id)).toBe(153000);
    const list = await agent.get('/api/money/accounts');
    expect(list.body[0].balanceMinor).toBe(153000);
  });

  it('is the opening balance for an account with no transactions', async () => {
    const { agent, scope } = await setup();
    const account = await createAccount(agent);
    expect(await balanceOf(scope, account.id)).toBe(150000);
  });
});

describe('GET /api/money/accounts', () => {
  it('lists active accounts and leaves out archived ones unless all=1', async () => {
    const { agent } = await setup();
    await createAccount(agent, { name: 'Active' });
    const old = await createAccount(agent, { name: 'Old', openingBalance: '0.00' });
    await agent.patch(`/api/money/accounts/${old.id}`).send({ archived: true }).expect(200);

    const active = await agent.get('/api/money/accounts');
    expect(active.body.map((a: { name: string }) => a.name)).toEqual(['Active']);
    const all = await agent.get('/api/money/accounts?all=1');
    expect(all.body.map((a: { name: string }) => a.name).sort()).toEqual(['Active', 'Old']);
  });

  it('has no displayMinor and needs no rates without a currency query', async () => {
    const { agent } = await setup();
    await createAccount(agent, { name: 'Dollars', currency: 'USD' });
    const res = await agent.get('/api/money/accounts');
    expect(res.status).toBe(200);
    expect(res.body[0]).not.toHaveProperty('displayMinor');
  });

  it('shows an AZN account in AZN with no rates stored', async () => {
    const { agent } = await setup();
    await createAccount(agent);
    const res = await agent.get('/api/money/accounts?currency=AZN');
    expect(res.status).toBe(200);
    expect(res.body[0].displayMinor).toBe(150000);
  });

  it('converts a USD account to AZN at the stored rate in exact minor units', async () => {
    const { deps, agent } = await setup();
    await deps.db.insert(fxRates).values({ date: TEST_TODAY, code: 'USD', aznPerUnit: 1.7 });
    await createAccount(agent, { name: 'Dollars', currency: 'USD', openingBalance: '100.00' });
    const res = await agent.get('/api/money/accounts?currency=AZN');
    expect(res.body[0].balanceMinor).toBe(10000);
    expect(res.body[0].displayMinor).toBe(17000);
  });

  it('converts an AZN account to USD at the stored rate', async () => {
    const { deps, agent } = await setup();
    await deps.db.insert(fxRates).values({ date: TEST_TODAY, code: 'USD', aznPerUnit: 1.7 });
    await createAccount(agent, { openingBalance: '170.00' });
    const res = await agent.get('/api/money/accounts?currency=USD');
    expect(res.body[0].displayMinor).toBe(10000);
  });

  it('answers 503 rates_missing when a foreign account has no rate', async () => {
    const { agent } = await setup();
    await createAccount(agent, { name: 'Dollars', currency: 'USD' });
    const res = await agent.get('/api/money/accounts?currency=AZN');
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('rates_missing');
  });

  it('rejects a display currency other than USD or AZN', async () => {
    const { agent } = await setup();
    const res = await agent.get('/api/money/accounts?currency=EUR');
    expect(res.status).toBe(400);
  });
});

describe('PATCH /api/money/accounts/:id', () => {
  it('renames an account', async () => {
    const { agent } = await setup();
    const account = await createAccount(agent);
    const res = await agent.patch(`/api/money/accounts/${account.id}`).send({ name: 'Kapital main' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Kapital main');
    expect(res.body.balanceMinor).toBe(150000);
  });

  it('archives an account whose balance is zero', async () => {
    const { agent } = await setup();
    const account = await createAccount(agent, { openingBalance: '0.00' });
    const res = await agent.patch(`/api/money/accounts/${account.id}`).send({ archived: true });
    expect(res.status).toBe(200);
    expect(res.body.archived).toBe(true);
  });

  it('refuses to archive an account with a balance', async () => {
    const { agent } = await setup();
    const account = await createAccount(agent);
    const res = await agent.patch(`/api/money/accounts/${account.id}`).send({ archived: true });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('balance_not_zero');
  });

  it('un-archives an account even when it has a balance', async () => {
    const { deps, agent } = await setup();
    const account = await createAccount(agent);
    await deps.db.update(accounts).set({ archived: true }).where(eq(accounts.id, account.id));
    const res = await agent.patch(`/api/money/accounts/${account.id}`).send({ archived: false });
    expect(res.status).toBe(200);
    expect(res.body.archived).toBe(false);
  });

  it('answers 404 for an unknown id', async () => {
    const { agent } = await setup();
    const res = await agent.patch(`/api/money/accounts/${MISSING_ID}`).send({ name: 'X' });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('not_found');
  });

  it('answers 400 for an id that is not a uuid', async () => {
    const { agent } = await setup();
    const res = await agent.patch('/api/money/accounts/nope').send({ name: 'X' });
    expect(res.status).toBe(400);
  });

  it('rejects an empty name', async () => {
    const { agent } = await setup();
    const account = await createAccount(agent);
    const res = await agent.patch(`/api/money/accounts/${account.id}`).send({ name: '  ' });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/money/accounts/:id/set-balance', () => {
  it('records a correction in Unrecorded when the balance differs', async () => {
    const { deps, agent, scope } = await setup();
    const account = await createAccount(agent);
    const res = await agent
      .post(`/api/money/accounts/${account.id}/set-balance`)
      .send({ balance: '1450.00', date: '2026-12-07' });
    expect(res.status).toBe(200);
    expect(res.body.account.balanceMinor).toBe(145000);
    expect(res.body.correction).toEqual({
      id: expect.any(String),
      accountId: account.id,
      kind: 'correction',
      amountMinor: -5000,
      currency: 'AZN',
      originalAmountMinor: null,
      originalCurrency: null,
      categoryId: await getUnrecordedId(scope),
      extraCategoryIds: [],
      tagIds: [],
      date: '2026-12-07',
      note: '',
      transferGroupId: null,
      billId: null,
      billMonth: null,
    });
    const rows = await deps.db.select().from(transactions).where(eq(transactions.accountId, account.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.kind).toBe('correction');
    expect(rows[0]?.categoryId).toBe(await getUnrecordedId(scope));
    expect(await balanceOf(scope, account.id)).toBe(145000);
  });

  it('records a positive correction when the balance goes up', async () => {
    const { agent } = await setup();
    const account = await createAccount(agent);
    const res = await agent
      .post(`/api/money/accounts/${account.id}/set-balance`)
      .send({ balance: '1600.50', date: TEST_TODAY });
    expect(res.body.correction.amountMinor).toBe(10050);
    expect(res.body.account.balanceMinor).toBe(160050);
  });

  it('adds nothing when the balance is already right', async () => {
    const { deps, agent } = await setup();
    const account = await createAccount(agent);
    const res = await agent
      .post(`/api/money/accounts/${account.id}/set-balance`)
      .send({ balance: '1500.00', date: TEST_TODAY });
    expect(res.status).toBe(200);
    expect(res.body.correction).toBeNull();
    expect(res.body.account.balanceMinor).toBe(150000);
    expect(await deps.db.select().from(transactions)).toHaveLength(0);
  });

  it('works from existing transactions and to a negative target', async () => {
    const { deps, agent, scope } = await setup();
    const account = await createAccount(agent);
    await deps.db
      .insert(transactions)
      .values({ userId: scope.userId, accountId: account.id, kind: 'expense', amountMinor: -2000, date: TEST_TODAY });
    const res = await agent
      .post(`/api/money/accounts/${account.id}/set-balance`)
      .send({ balance: '-10.00', date: TEST_TODAY });
    expect(res.status).toBe(200);
    expect(res.body.correction.amountMinor).toBe(-149000);
    expect(res.body.account.balanceMinor).toBe(-1000);
  });

  it('refuses an archived account with 409 account_archived', async () => {
    const { deps, agent } = await setup();
    const account = await createAccount(agent);
    await deps.db.update(accounts).set({ archived: true }).where(eq(accounts.id, account.id));
    const res = await agent
      .post(`/api/money/accounts/${account.id}/set-balance`)
      .send({ balance: '10.00', date: TEST_TODAY });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('account_archived');
  });

  it('answers 404 for an unknown id', async () => {
    const { agent } = await setup();
    const res = await agent
      .post(`/api/money/accounts/${MISSING_ID}/set-balance`)
      .send({ balance: '10.00', date: TEST_TODAY });
    expect(res.status).toBe(404);
  });

  it('answers 400 for an id that is not a uuid', async () => {
    const { agent } = await setup();
    const res = await agent.post('/api/money/accounts/nope/set-balance').send({ balance: '10.00', date: TEST_TODAY });
    expect(res.status).toBe(400);
  });

  it('rejects a missing date, a bad date and a 3-decimal balance', async () => {
    const { agent } = await setup();
    const account = await createAccount(agent);
    const url = `/api/money/accounts/${account.id}/set-balance`;
    expect((await agent.post(url).send({ balance: '10.00' })).status).toBe(400);
    expect((await agent.post(url).send({ balance: '10.00', date: '2026-13-40' })).status).toBe(400);
    expect((await agent.post(url).send({ balance: '10.005', date: TEST_TODAY })).status).toBe(400);
  });
});

describe('wallet accounts', () => {
  const MESSAGE = 'Pick a bank or cash account.';

  it('are absent from the account list, archived or not, and the list still needs no rates', async () => {
    const { deps, agent } = await setup();
    await createAccount(agent, { name: 'Bank' });
    await seedWallet(deps.db, { label: 'Phantom' });
    await seedWallet(deps.db, {
      label: 'Old wallet',
      address: '0x0000000000000000000000000000000000000001',
      family: 'evm',
      archived: true,
    });
    for (const path of ['/api/money/accounts', '/api/money/accounts?all=1', '/api/money/accounts?currency=AZN']) {
      const res = await agent.get(path);
      expect(res.status).toBe(200);
      expect(res.body.map((a: { name: string }) => a.name)).toEqual(['Bank']);
    }
  });

  it('cannot be created through the account route', async () => {
    const { agent } = await setup();
    const res = await agent
      .post('/api/money/accounts')
      .send({ name: 'Sneaky', type: 'wallet', currency: 'USD', openingBalance: '0.00' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });

  it('cannot be renamed or archived through the account route', async () => {
    const { deps, agent } = await setup();
    const id = await seedWallet(deps.db, { label: 'Phantom' });
    for (const body of [{ name: 'Renamed' }, { archived: true }, {}]) {
      const res = await agent.patch(`/api/money/accounts/${id}`).send(body);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'not_a_manual_account', details: MESSAGE });
    }
    const [row] = await deps.db.select().from(accounts).where(eq(accounts.id, id));
    expect(row).toMatchObject({ name: 'Phantom', archived: false });
  });

  it('cannot have its balance set, and nothing is recorded', async () => {
    const { deps, agent } = await setup();
    const id = await seedWallet(deps.db);
    const res = await agent.post(`/api/money/accounts/${id}/set-balance`).send({ balance: '10.00', date: TEST_TODAY });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'not_a_manual_account', details: MESSAGE });
    expect(await deps.db.select().from(transactions)).toEqual([]);
  });
});

describe('authentication', () => {
  it('answers 401 on every accounts route without a session', async () => {
    const { app } = await setup();
    const anon = request(app);
    expect((await anon.get('/api/money/accounts')).status).toBe(401);
    expect((await anon.post('/api/money/accounts').send({})).status).toBe(401);
    expect((await anon.patch(`/api/money/accounts/${MISSING_ID}`).send({})).status).toBe(401);
    expect((await anon.post(`/api/money/accounts/${MISSING_ID}/set-balance`).send({})).status).toBe(401);
  });
});

describe('PATCH /api/money/accounts/:id type and currency', () => {
  it('changes the type and the currency and keeps every amount’s number', async () => {
    const { agent } = await setup();
    const account = await createAccount(agent);
    const res = await agent.patch(`/api/money/accounts/${account.id}`).send({ type: 'cash', currency: 'USD' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ type: 'cash', currency: 'USD', balanceMinor: 150000 });
  });

  it('refuses the wallet type', async () => {
    const { agent } = await setup();
    const account = await createAccount(agent);
    expect((await agent.patch(`/api/money/accounts/${account.id}`).send({ type: 'wallet' })).status).toBe(400);
  });
});

describe('DELETE /api/money/accounts/:id', () => {
  it('deletes the account with its transactions', async () => {
    const { deps, agent } = await setup();
    const account = await createAccount(agent);
    await agent.post(`/api/money/accounts/${account.id}/set-balance`).send({ balance: '10.00', date: TEST_TODAY });
    expect((await agent.delete(`/api/money/accounts/${account.id}`)).status).toBe(204);
    expect(await deps.db.select().from(accounts).where(eq(accounts.id, account.id))).toEqual([]);
    expect(await deps.db.select().from(transactions).where(eq(transactions.accountId, account.id))).toEqual([]);
  });

  it('keeps a transfer’s other side as a correction so the other balance stays', async () => {
    const { deps, agent, scope } = await setup();
    const gone = await createAccount(agent, { name: 'Old bank' });
    const kept = await createAccount(agent, { name: 'Cash', type: 'cash', openingBalance: '0.00' });
    const moved = await agent.post('/api/money/transfers').send({
      fromAccountId: gone.id,
      toAccountId: kept.id,
      amountOut: '100.00',
      amountIn: '100.00',
      date: TEST_TODAY,
    });
    expect(moved.status).toBe(201);
    expect((await agent.delete(`/api/money/accounts/${gone.id}`)).status).toBe(204);
    expect(await balanceOf(scope, kept.id)).toBe(10000);
    const [row] = await deps.db.select().from(transactions).where(eq(transactions.accountId, kept.id));
    expect(row).toMatchObject({
      kind: 'correction',
      transferGroupId: null,
      categoryId: await getUnrecordedId(scope),
      note: 'Transfer from Old bank',
    });
  });

  it('answers 404 for a missing account and 400 for a wallet', async () => {
    const { deps, agent } = await setup();
    expect((await agent.delete(`/api/money/accounts/${MISSING_ID}`)).status).toBe(404);
    const walletId = await seedWallet(deps.db);
    expect((await agent.delete(`/api/money/accounts/${walletId}`)).status).toBe(400);
  });
});
