import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { serverModules } from '../src/modules';
import { expensesModule } from '../src/modules/expenses';
import { bills } from '../src/modules/expenses/schema';
import { categories } from '../src/modules/money/schema';
import { moduleDepsOf } from '../src/modules/runtime';
import { resetDb, seedAll, testDeps } from './helpers';

async function seedBills(): Promise<void> {
  await expensesModule.seed!(moduleDepsOf(await testDeps(), serverModules));
}

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
});

describe('the default bills seed', () => {
  it('adds Claude and Spotify on a first install, after money’s categories', async () => {
    const { db } = await testDeps();
    await seedAll();
    const [subscriptions] = await db.select().from(categories).where(eq(categories.name, 'Subscriptions'));
    const rows = await db.select().from(bills).orderBy(bills.name);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      name: 'Claude',
      amountMinor: 10000,
      currency: 'USD',
      cadence: 'monthly',
      dueDay: 1,
      dueMonth: null,
      categoryId: subscriptions!.id,
      accountId: null,
    });
    expect(rows[1]).toMatchObject({ name: 'Spotify', amountMinor: 750, categoryId: subscriptions!.id });
  });

  it('adds Claude and Spotify switched on from this month', async () => {
    const { db } = await testDeps();
    await seedAll();
    const rows = await db.select().from(bills).orderBy(bills.name);
    expect(rows.map((row) => [row.name, row.activeFrom, row.archivedAt])).toEqual([
      ['Claude', '2026-12-01', null],
      ['Spotify', '2026-12-01', null],
    ]);
  });

  it('adds no bills when no expense category is called Subscriptions', async () => {
    const { db } = await testDeps();
    await db.insert(categories).values([
      { name: 'Mine', kind: 'expense' },
      { name: 'Subscriptions', kind: 'income', position: 1 },
    ]);
    await seedBills();
    expect(await db.select().from(bills)).toEqual([]);
  });

  it('seeds the two bills once, then never again, when a Subscriptions expense category exists and there are no bills', async () => {
    const { db } = await testDeps();
    await db.insert(categories).values({ name: 'Subscriptions', kind: 'expense' });
    await seedBills();
    expect(await db.select({ name: bills.name }).from(bills).orderBy(bills.name)).toEqual([
      { name: 'Claude' },
      { name: 'Spotify' },
    ]);
    await db.delete(bills).where(eq(bills.name, 'Spotify'));
    await seedBills();
    expect(await db.select({ name: bills.name }).from(bills)).toEqual([{ name: 'Claude' }]);
  });

  it('adds no bills again once any bill exists', async () => {
    const { db } = await testDeps();
    await seedAll();
    await db.delete(bills).where(eq(bills.name, 'Claude'));
    await seedBills();
    expect(await db.select({ name: bills.name }).from(bills)).toEqual([{ name: 'Spotify' }]);
  });

  it('lists money before expenses in the registry', () => {
    const ids = serverModules.map((module) => module.id);
    expect(ids.indexOf('money')).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf('money')).toBeLessThan(ids.indexOf('expenses'));
  });
});
