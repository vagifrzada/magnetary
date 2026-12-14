import { eq } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { bills, categories, monthBills, transactions } from '../src/db/schema';
import { addAccount, addBill, billBody, categoryId, monthOn } from './expenses-helpers';
import { loggedInAgent, resetDb, seedAll, testDeps, testModules } from './helpers';

const MISSING_ID = '00000000-0000-4000-8000-000000000000';

async function setup() {
  const deps = await testDeps();
  await seedAll();
  const app = createApp(deps, testModules());
  return { deps, app, agent: await loggedInAgent(app) };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

async function archive(ctx: Ctx, id: string) {
  const res = await ctx.agent.patch(`/api/money/categories/${id}`).send({ archived: true });
  expect(res.status).toBe(200);
}

/** Gifts with one expense and one monthly bill (so December has a row for it too). */
async function usedGifts(ctx: Ctx) {
  const gifts = await categoryId(ctx.deps.db, 'Gifts');
  const account = await addAccount(ctx.agent, 'AZN');
  const spent = await ctx.agent
    .post('/api/money/transactions')
    .send({ kind: 'expense', accountId: account.id, amount: '20.00', categoryId: gifts, date: '2026-12-05' });
  expect(spent.status).toBe(201);
  await addBill(ctx.agent, billBody(gifts, { name: 'Flowers' }));
  await monthOn(ctx.agent, '2026-12');
  return gifts;
}

beforeEach(async () => {
  await resetDb((await testDeps()).db);
});

describe('GET /api/money/categories/:id/usage', () => {
  it('counts the transactions and the bills, month rows included, that use a category', async () => {
    const ctx = await setup();
    const gifts = await usedGifts(ctx);

    const res = await ctx.agent.get(`/api/money/categories/${gifts}/usage`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ transactions: 1, bills: 2 });
  });

  it('answers 404 for a category that does not exist', async () => {
    const ctx = await setup();
    expect((await ctx.agent.get(`/api/money/categories/${MISSING_ID}/usage`)).status).toBe(404);
  });
});

describe('DELETE /api/money/categories/:id', () => {
  it('answers 401 without a session', async () => {
    const ctx = await setup();
    expect((await request(ctx.app).delete(`/api/money/categories/${MISSING_ID}`)).status).toBe(401);
  });

  it('deletes an archived category nothing uses', async () => {
    const ctx = await setup();
    const travel = await categoryId(ctx.deps.db, 'Travel');
    await archive(ctx, travel);

    expect((await ctx.agent.delete(`/api/money/categories/${travel}`)).status).toBe(204);
    expect(await ctx.deps.db.select().from(categories).where(eq(categories.id, travel))).toEqual([]);
  });

  it('refuses a category that is not archived with 409', async () => {
    const ctx = await setup();
    const travel = await categoryId(ctx.deps.db, 'Travel');

    const res = await ctx.agent.delete(`/api/money/categories/${travel}`);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'not_archived' });
  });

  it('refuses the system category with 400 and a missing one with 404', async () => {
    const ctx = await setup();
    const unrecorded = await categoryId(ctx.deps.db, 'Unrecorded');
    expect((await ctx.agent.delete(`/api/money/categories/${unrecorded}`)).status).toBe(400);
    expect((await ctx.agent.delete(`/api/money/categories/${MISSING_ID}`)).status).toBe(404);
  });

  it('asks where to move what still uses the category, and keeps it until told', async () => {
    const ctx = await setup();
    const gifts = await usedGifts(ctx);
    await archive(ctx, gifts);

    const res = await ctx.agent.delete(`/api/money/categories/${gifts}`);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'in_use' });
    expect(await ctx.deps.db.select().from(categories).where(eq(categories.id, gifts))).toHaveLength(1);
  });

  it('moves the transactions, bills and month rows to the chosen category, then deletes it', async () => {
    const ctx = await setup();
    const gifts = await usedGifts(ctx);
    const shopping = await categoryId(ctx.deps.db, 'Shopping');
    await archive(ctx, gifts);

    expect((await ctx.agent.delete(`/api/money/categories/${gifts}?moveTo=${shopping}`)).status).toBe(204);

    const { db } = ctx.deps;
    expect(await db.select().from(categories).where(eq(categories.id, gifts))).toEqual([]);
    expect((await db.select().from(transactions)).map((row) => row.categoryId)).toContain(shopping);
    expect((await db.select().from(transactions).where(eq(transactions.categoryId, gifts))).length).toBe(0);
    const [flowers] = await db.select().from(bills).where(eq(bills.name, 'Flowers'));
    expect(flowers?.categoryId).toBe(shopping);
    expect(
      (await db.select().from(monthBills).where(eq(monthBills.name, 'Flowers'))).map((row) => row.categoryId),
    ).toEqual([shopping]);
  });

  it('refuses to move into itself, an archived category or one of the other kind, and changes nothing', async () => {
    const ctx = await setup();
    const gifts = await usedGifts(ctx);
    const salary = await categoryId(ctx.deps.db, 'Salary');
    const travel = await categoryId(ctx.deps.db, 'Travel');
    await archive(ctx, gifts);
    await archive(ctx, travel);

    for (const target of [gifts, salary, travel, MISSING_ID]) {
      const res = await ctx.agent.delete(`/api/money/categories/${gifts}?moveTo=${target}`);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'bad_move_target' });
    }
    const [flowers] = await ctx.deps.db.select().from(bills).where(eq(bills.name, 'Flowers'));
    expect(flowers?.categoryId).toBe(gifts);
  });
});
