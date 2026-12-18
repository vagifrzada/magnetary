import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { count, eq } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { categories } from '../src/db/schema';
import { hashPassword } from '../src/auth/password';
import { createUser } from '../src/auth/users';
import { getUnrecordedId, seedCategories } from '../src/modules/money/seed';
import { userScope } from '../src/modules/scope';
import { testDatabaseUrl } from './global-setup';
import {
  loggedInAgent,
  resetDb,
  seedAll,
  TEST_EMAIL,
  TEST_PASSWORD,
  TEST_TODAY,
  testDeps,
  testModules,
  testScope,
} from './helpers';

const run = promisify(execFile);
const serverDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

const EXPENSES = [
  'Groceries',
  'Eating out',
  'Transportation',
  'Housing & utilities',
  'Subscriptions',
  'Health',
  'Shopping',
  'Entertainment',
  'Travel',
  'Gifts',
  'Fees & taxes',
  'Other',
];
const INCOME = ['Salary', 'Business', 'Crypto income', 'Other income'];

/** The owner is logged in with no categories yet: a test seeds them with `reseed` when it needs them. */
async function setup() {
  const deps = await testDeps();
  const app = createApp(deps, testModules());
  await unseededScope();
  return { deps, app, agent: await loggedInAgent(app) };
}

type Agent = Awaited<ReturnType<typeof setup>>['agent'];

beforeEach(async () => {
  await resetDb((await testDeps()).db);
});

/** Runs the owner's category seed again, as every boot does. */
async function reseed() {
  await seedCategories(await testScope());
}

/** The owner as a user is before any seed has run for it. */
async function unseededScope() {
  const deps = await testDeps();
  const user = await createUser(deps.db, {
    email: TEST_EMAIL,
    name: 'Owner',
    passwordHash: await hashPassword(TEST_PASSWORD, 4),
    role: 'admin',
  });
  return userScope(deps, user.id);
}

describe('seedCategories', () => {
  it('inserts 17 categories and stays at 17 when run twice', async () => {
    const { db } = await testDeps();
    await seedAll();
    await reseed();
    const [row] = await db.select({ n: count() }).from(categories);
    expect(row?.n).toBe(17);
  });

  it('lists expenses, then income, then Unrecorded, with positions 0 to 16', async () => {
    const { db } = await testDeps();
    await seedAll();
    const rows = await db.select().from(categories).orderBy(categories.position);
    expect(rows.map((r) => r.name)).toEqual([...EXPENSES, ...INCOME, 'Unrecorded']);
    expect(rows.map((r) => r.position)).toEqual(Array.from({ length: 17 }, (_, i) => i));
    expect(rows.map((r) => r.kind)).toEqual([
      ...EXPENSES.map(() => 'expense'),
      ...INCOME.map(() => 'income'),
      'system',
    ]);
    expect(rows.every((r) => r.limitMinor === null && !r.archived)).toBe(true);
  });

  it('leaves positions and ids stable when run twice', async () => {
    const { db } = await testDeps();
    await seedAll();
    const before = await db.select().from(categories).orderBy(categories.position);
    await reseed();
    const after = await db.select().from(categories).orderBy(categories.position);
    expect(after).toEqual(before);
  });

  it('keeps a limit and archived flag the owner has set', async () => {
    const { db } = await testDeps();
    await seedAll();
    await db
      .update(categories)
      .set({ limitMinor: 5000, limitCurrency: 'USD', archived: true })
      .where(eq(categories.name, 'Travel'));
    await reseed();
    const [travel] = await db.select().from(categories).where(eq(categories.name, 'Travel'));
    expect(travel).toMatchObject({ limitMinor: 5000, limitCurrency: 'USD', archived: true });
  });

  it('does not bring a renamed default back on the next run', async () => {
    const { db } = await testDeps();
    await seedAll();
    await db.update(categories).set({ name: 'Food' }).where(eq(categories.name, 'Groceries'));
    await db.update(categories).set({ name: 'Pay' }).where(eq(categories.name, 'Salary'));
    await reseed();
    const rows = await db.select({ name: categories.name }).from(categories);
    expect(rows).toHaveLength(17);
    expect(rows.map((r) => r.name)).toEqual(expect.arrayContaining(['Food', 'Pay']));
    expect(rows.map((r) => r.name)).not.toContain('Groceries');
    expect(rows.map((r) => r.name)).not.toContain('Salary');
  });

  it('adds no defaults when the owner already has expense or income categories', async () => {
    const { db } = await testDeps();
    const scope = await unseededScope();
    await db.insert(categories).values({ userId: scope.userId, name: 'Mine', kind: 'expense', position: 40 });
    await seedCategories(scope);
    const rows = await db.select().from(categories).orderBy(categories.position);
    expect(rows.map((r) => r.name)).toEqual(['Mine', 'Unrecorded']);
    expect(rows[1]).toMatchObject({ kind: 'system', position: 41 });
  });

  it('counts archived categories as existing, so deleting every default is respected', async () => {
    const { db } = await testDeps();
    await seedAll();
    await db.update(categories).set({ archived: true });
    await reseed();
    const [row] = await db.select({ n: count() }).from(categories);
    expect(row?.n).toBe(17);
  });

  it('recreates the system category when it is missing, even after a rename of the others', async () => {
    const { db } = await testDeps();
    await seedAll();
    await db.update(categories).set({ name: 'Food' }).where(eq(categories.name, 'Groceries'));
    await db.delete(categories).where(eq(categories.kind, 'system'));
    await reseed();
    const system = await db.select().from(categories).where(eq(categories.kind, 'system'));
    expect(system.map((r) => r.name)).toEqual(['Unrecorded']);
    const [row] = await db.select({ n: count() }).from(categories);
    expect(row?.n).toBe(17);
  });

  it('keeps a renamed system category instead of adding a second one', async () => {
    const { db } = await testDeps();
    await seedAll();
    await db.update(categories).set({ name: 'Unsorted' }).where(eq(categories.kind, 'system'));
    await reseed();
    const system = await db.select().from(categories).where(eq(categories.kind, 'system'));
    expect(system.map((r) => r.name)).toEqual(['Unsorted']);
  });
});

describe('getUnrecordedId', () => {
  it('returns the id of the system category', async () => {
    const { db } = await testDeps();
    await seedAll();
    const [row] = await db.select().from(categories).where(eq(categories.name, 'Unrecorded'));
    expect(await getUnrecordedId(await testScope())).toBe(row?.id);
  });

  it('throws when the defaults were never seeded', async () => {
    await expect(getUnrecordedId(await unseededScope())).rejects.toThrow('Unrecorded');
  });
});

describe('seed script', () => {
  it('seeds the database named by DATABASE_URL and exits', async () => {
    const { db } = await testDeps();
    await unseededScope();
    await run('npm', ['run', 'seed'], {
      cwd: serverDir,
      env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    });
    const [row] = await db.select({ n: count() }).from(categories);
    expect(row?.n).toBe(17);
  }, 30_000);
});

describe('GET /api/money/categories', () => {
  it('answers 401 without a session', async () => {
    const { app } = await setup();
    const res = await request(app).get('/api/money/categories');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'unauthorized' });
  });

  it('returns an empty list before anything is seeded', async () => {
    const { agent } = await setup();
    const res = await agent.get('/api/money/categories');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('lists the seeded categories by position, including the system one', async () => {
    const { agent } = await setup();
    await reseed();
    const res = await agent.get('/api/money/categories');
    expect(res.status).toBe(200);
    expect(res.body.map((c: { name: string }) => c.name)).toEqual([...EXPENSES, ...INCOME, 'Unrecorded']);
    expect(res.body[0]).toEqual({
      id: expect.any(String),
      name: 'Groceries',
      kind: 'expense',
      limitMinor: null,
      limitCurrency: null,
      position: 0,
      archived: false,
    });
    expect(res.body.at(-1)).toMatchObject({ name: 'Unrecorded', kind: 'system' });
  });

  it('hides archived categories unless ?all=1', async () => {
    const { deps, agent } = await setup();
    await reseed();
    await deps.db.update(categories).set({ archived: true }).where(eq(categories.name, 'Gifts'));
    const visible = await agent.get('/api/money/categories');
    expect(visible.body.map((c: { name: string }) => c.name)).not.toContain('Gifts');
    expect(visible.body).toHaveLength(16);
    const all = await agent.get('/api/money/categories?all=1');
    expect(all.body).toHaveLength(17);
    expect(all.body.find((c: { name: string }) => c.name === 'Gifts')).toMatchObject({ archived: true });
  });

  it('keeps archived ones hidden for other values of all', async () => {
    const { deps, agent } = await setup();
    await reseed();
    await deps.db.update(categories).set({ archived: true }).where(eq(categories.name, 'Gifts'));
    const res = await agent.get('/api/money/categories?all=0');
    expect(res.body).toHaveLength(16);
  });
});

describe('POST /api/money/categories', () => {
  it('answers 401 without a session', async () => {
    const { app } = await setup();
    const res = await request(app).post('/api/money/categories').send({ name: 'Pets', kind: 'expense' });
    expect(res.status).toBe(401);
  });

  it('creates a category without a limit', async () => {
    const { agent } = await setup();
    const res = await agent.post('/api/money/categories').send({ name: 'Pets', kind: 'expense' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      name: 'Pets',
      kind: 'expense',
      limitMinor: null,
      limitCurrency: null,
      position: 0,
      archived: false,
    });
  });

  it('converts the limit to minor units', async () => {
    const { agent } = await setup();
    const res = await agent
      .post('/api/money/categories')
      .send({ name: 'Eating out', kind: 'expense', limitAmount: '500', limitCurrency: 'AZN' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ limitMinor: 50000, limitCurrency: 'AZN' });
  });

  it('keeps cents in the limit', async () => {
    const { agent } = await setup();
    const res = await agent
      .post('/api/money/categories')
      .send({ name: 'Fuel', kind: 'expense', limitAmount: '12.50', limitCurrency: 'USD' });
    expect(res.body).toMatchObject({ limitMinor: 1250, limitCurrency: 'USD' });
  });

  it('treats null limit fields as no limit', async () => {
    const { agent } = await setup();
    const res = await agent
      .post('/api/money/categories')
      .send({ name: 'Pets', kind: 'income', limitAmount: null, limitCurrency: null });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ kind: 'income', limitMinor: null, limitCurrency: null });
  });

  it('appends after the highest position', async () => {
    const { agent } = await setup();
    await reseed();
    const res = await agent.post('/api/money/categories').send({ name: 'Pets', kind: 'expense' });
    expect(res.body.position).toBe(17);
    const next = await agent.post('/api/money/categories').send({ name: 'Books', kind: 'expense' });
    expect(next.body.position).toBe(18);
  });

  it('rejects a limit amount without a currency with 400', async () => {
    const { agent } = await setup();
    const res = await agent.post('/api/money/categories').send({ name: 'Pets', kind: 'expense', limitAmount: '500' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });

  it('rejects a limit currency without an amount with 400', async () => {
    const { agent } = await setup();
    const res = await agent.post('/api/money/categories').send({ name: 'Pets', kind: 'expense', limitCurrency: 'USD' });
    expect(res.status).toBe(400);
  });

  it('rejects the limit currency EUR with 400', async () => {
    const { agent } = await setup();
    const res = await agent
      .post('/api/money/categories')
      .send({ name: 'Pets', kind: 'expense', limitAmount: '500', limitCurrency: 'EUR' });
    expect(res.status).toBe(400);
  });

  it.each([
    ['an empty name', { name: '', kind: 'expense' }],
    ['a blank name', { name: '   ', kind: 'expense' }],
    ['a name over 40 characters', { name: 'x'.repeat(41), kind: 'expense' }],
    ['no name', { kind: 'expense' }],
    ['no kind', { name: 'Pets' }],
    ['an unknown kind', { name: 'Pets', kind: 'savings' }],
    ['a zero limit', { name: 'Pets', kind: 'expense', limitAmount: '0', limitCurrency: 'USD' }],
    ['a limit with 3 decimals', { name: 'Pets', kind: 'expense', limitAmount: '1.005', limitCurrency: 'USD' }],
  ])('rejects %s with 400', async (_label, body) => {
    const { agent } = await setup();
    const res = await agent.post('/api/money/categories').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });

  it('rejects the system kind with 400 and creates nothing', async () => {
    const { deps, agent } = await setup();
    const res = await agent.post('/api/money/categories').send({ name: 'Mine', kind: 'system' });
    expect(res.status).toBe(400);
    const [row] = await deps.db.select({ n: count() }).from(categories);
    expect(row?.n).toBe(0);
  });

  it('rejects a limit too large to store with 400 instead of failing', async () => {
    const { agent } = await setup();
    const res = await agent
      .post('/api/money/categories')
      .send({ name: 'Pets', kind: 'expense', limitAmount: '99999999999999999999', limitCurrency: 'USD' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });

  it('answers 400 for malformed JSON', async () => {
    const { agent } = await setup();
    const res = await agent.post('/api/money/categories').set('Content-Type', 'application/json').send('{oops');
    expect(res.status).toBe(400);
  });

  it('answers 409 duplicate_name for a name already used', async () => {
    const { agent } = await setup();
    await reseed();
    const res = await agent.post('/api/money/categories').send({ name: 'Groceries', kind: 'expense' });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'duplicate_name' });
  });

  it('answers 409 for the name of the system category', async () => {
    const { agent } = await setup();
    await reseed();
    const res = await agent.post('/api/money/categories').send({ name: 'Unrecorded', kind: 'expense' });
    expect(res.status).toBe(409);
  });

  it('trims the name before storing and comparing', async () => {
    const { agent } = await setup();
    const created = await agent.post('/api/money/categories').send({ name: '  Pets  ', kind: 'expense' });
    expect(created.body.name).toBe('Pets');
    const again = await agent.post('/api/money/categories').send({ name: 'Pets', kind: 'expense' });
    expect(again.status).toBe(409);
  });

  it('compares names case-sensitively, as the database does', async () => {
    // The unique index is on the raw text, so 'pets' and 'Pets' are two categories.
    const { agent } = await setup();
    expect((await agent.post('/api/money/categories').send({ name: 'Pets', kind: 'expense' })).status).toBe(201);
    expect((await agent.post('/api/money/categories').send({ name: 'pets', kind: 'expense' })).status).toBe(201);
  });

  it('keeps working after a duplicate attempt', async () => {
    const { agent } = await setup();
    await agent.post('/api/money/categories').send({ name: 'Pets', kind: 'expense' });
    await agent.post('/api/money/categories').send({ name: 'Pets', kind: 'expense' });
    const res = await agent.post('/api/money/categories').send({ name: 'Books', kind: 'expense' });
    expect(res.status).toBe(201);
    expect(res.body.position).toBe(1);
  });
});

describe('PATCH /api/money/categories/:id', () => {
  async function created(agent: Agent, body: object = {}) {
    const res = await agent.post('/api/money/categories').send({ name: 'Pets', kind: 'expense', ...body });
    return res.body as { id: string };
  }

  it('answers 401 without a session', async () => {
    const { app } = await setup();
    const res = await request(app).patch(`/api/money/categories/${MISSING_ID}`).send({ name: 'x' });
    expect(res.status).toBe(401);
  });

  it('archives a category and hides it from GET', async () => {
    const { agent } = await setup();
    const { id } = await created(agent);
    const res = await agent.patch(`/api/money/categories/${id}`).send({ archived: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, archived: true });
    expect((await agent.get('/api/money/categories')).body).toEqual([]);
    expect((await agent.get('/api/money/categories?all=1')).body).toHaveLength(1);
  });

  it('unarchives a category', async () => {
    const { agent } = await setup();
    const { id } = await created(agent);
    await agent.patch(`/api/money/categories/${id}`).send({ archived: true });
    const res = await agent.patch(`/api/money/categories/${id}`).send({ archived: false });
    expect(res.body.archived).toBe(false);
    expect((await agent.get('/api/money/categories')).body).toHaveLength(1);
  });

  it('renames a category and leaves the rest alone', async () => {
    const { agent } = await setup();
    const { id } = await created(agent, { limitAmount: '20', limitCurrency: 'USD' });
    const res = await agent.patch(`/api/money/categories/${id}`).send({ name: ' Animals ' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name: 'Animals',
      kind: 'expense',
      limitMinor: 2000,
      limitCurrency: 'USD',
      position: 0,
    });
  });

  it('sets a limit', async () => {
    const { agent } = await setup();
    const { id } = await created(agent);
    const res = await agent.patch(`/api/money/categories/${id}`).send({ limitAmount: '75.25', limitCurrency: 'AZN' });
    expect(res.body).toMatchObject({ limitMinor: 7525, limitCurrency: 'AZN' });
  });

  it('changes a limit', async () => {
    const { agent } = await setup();
    const { id } = await created(agent, { limitAmount: '20', limitCurrency: 'USD' });
    const res = await agent.patch(`/api/money/categories/${id}`).send({ limitAmount: '30', limitCurrency: 'AZN' });
    expect(res.body).toMatchObject({ limitMinor: 3000, limitCurrency: 'AZN' });
  });

  it('clears a limit when both fields are null', async () => {
    const { agent } = await setup();
    const { id } = await created(agent, { limitAmount: '20', limitCurrency: 'USD' });
    const res = await agent.patch(`/api/money/categories/${id}`).send({ limitAmount: null, limitCurrency: null });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ limitMinor: null, limitCurrency: null });
    const list = await agent.get('/api/money/categories');
    expect(list.body[0]).toMatchObject({ limitMinor: null, limitCurrency: null });
  });

  it('changes the kind, takes an income too once it is both, and refuses to drop a kind still in use', async () => {
    const { agent } = await setup();
    const { id } = await created(agent, { limitAmount: '20', limitCurrency: 'USD' });
    const account = await agent
      .post('/api/money/accounts')
      .send({ name: 'Cash', type: 'cash', currency: 'AZN', openingBalance: '0' });
    const tx = { accountId: account.body.id, amount: '5', categoryId: id, date: TEST_TODAY };

    expect((await agent.post('/api/money/transactions').send({ ...tx, kind: 'income' })).status).toBe(400);
    const both = await agent.patch(`/api/money/categories/${id}`).send({ kind: 'both' });
    expect(both.status).toBe(200);
    expect(both.body).toMatchObject({ kind: 'both', limitMinor: 2000 });
    expect((await agent.post('/api/money/transactions').send({ ...tx, kind: 'income' })).status).toBe(201);
    expect((await agent.post('/api/money/transactions').send({ ...tx, kind: 'expense' })).status).toBe(201);

    const refused = await agent.patch(`/api/money/categories/${id}`).send({ kind: 'income' });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe('kind_in_use');
    const list = await agent.get('/api/money/categories');
    expect(list.body[0]).toMatchObject({ id, kind: 'both' });
  });

  it('accepts an empty body and returns the category unchanged', async () => {
    const { agent } = await setup();
    const { id } = await created(agent, { limitAmount: '20', limitCurrency: 'USD' });
    const res = await agent.patch(`/api/money/categories/${id}`).send({});
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, name: 'Pets', limitMinor: 2000 });
  });

  it('rejects a limit amount without a currency with 400', async () => {
    const { agent } = await setup();
    const { id } = await created(agent);
    const res = await agent.patch(`/api/money/categories/${id}`).send({ limitAmount: '5' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });

  it('rejects clearing only one of the limit fields with 400', async () => {
    const { agent } = await setup();
    const { id } = await created(agent, { limitAmount: '20', limitCurrency: 'USD' });
    const res = await agent.patch(`/api/money/categories/${id}`).send({ limitAmount: null });
    expect(res.status).toBe(400);
  });

  it('rejects the limit currency EUR with 400', async () => {
    const { agent } = await setup();
    const { id } = await created(agent);
    const res = await agent.patch(`/api/money/categories/${id}`).send({ limitAmount: '5', limitCurrency: 'EUR' });
    expect(res.status).toBe(400);
  });

  it('rejects an invalid name with 400', async () => {
    const { agent } = await setup();
    const { id } = await created(agent);
    expect((await agent.patch(`/api/money/categories/${id}`).send({ name: '' })).status).toBe(400);
    expect((await agent.patch(`/api/money/categories/${id}`).send({ name: 'x'.repeat(41) })).status).toBe(400);
  });

  it('rejects a limit too large to store with 400', async () => {
    const { agent } = await setup();
    const { id } = await created(agent);
    const res = await agent
      .patch(`/api/money/categories/${id}`)
      .send({ limitAmount: '99999999999999999999', limitCurrency: 'USD' });
    expect(res.status).toBe(400);
  });

  it('answers 404 not_found for an unknown id', async () => {
    const { agent } = await setup();
    const res = await agent.patch(`/api/money/categories/${MISSING_ID}`).send({ archived: true });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'not_found' });
  });

  it('answers 400 for an id that is not a uuid', async () => {
    const { agent } = await setup();
    const res = await agent.patch('/api/money/categories/not-a-uuid').send({ archived: true });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });

  it('answers 409 duplicate_name when a rename collides', async () => {
    const { agent } = await setup();
    await created(agent);
    const { id } = await created(agent, { name: 'Books' });
    const res = await agent.patch(`/api/money/categories/${id}`).send({ name: 'Pets' });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'duplicate_name' });
  });

  it('allows renaming a category to its own name', async () => {
    const { agent } = await setup();
    const { id } = await created(agent);
    const res = await agent.patch(`/api/money/categories/${id}`).send({ name: 'Pets' });
    expect(res.status).toBe(200);
  });

  it('answers 400 system_category when patching Unrecorded', async () => {
    const { deps, agent } = await setup();
    await reseed();
    const id = await getUnrecordedId(await testScope());
    const res = await agent.patch(`/api/money/categories/${id}`).send({ archived: true });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'system_category' });
    const [row] = await deps.db.select().from(categories).where(eq(categories.id, id));
    expect(row?.archived).toBe(false);
  });

  it('refuses to rename Unrecorded too', async () => {
    const { agent } = await setup();
    await reseed();
    const id = await getUnrecordedId(await testScope());
    const res = await agent.patch(`/api/money/categories/${id}`).send({ name: 'Lost' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('system_category');
  });
});
