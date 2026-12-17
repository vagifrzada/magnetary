import { getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { expect, it, vi } from 'vitest';
import * as schema from '../src/db/schema';
import { dayNotes, fxRates } from '../src/db/schema';
import { createCryptoModule } from '../src/modules/crypto';
import { moduleDepsOf } from '../src/modules/runtime';
import { resetDb, testDeps, testModules, testScope } from './helpers';
import { seedWallet } from './wallet-fixtures';

it('resetDb empties every table', async () => {
  const { db } = await testDeps();
  await resetDb(db);
  const { userId } = await testScope();
  await db.insert(fxRates).values({ date: '2026-12-04', code: 'USD', aznPerUnit: 1.7 });
  await db.insert(dayNotes).values({ userId, date: '2026-12-08', body: 'Hello' });
  await resetDb(db);
  const tables = Object.values<unknown>(schema).filter((value): value is PgTable => is(value, PgTable));
  expect(tables).toHaveLength(27);
  for (const table of tables) expect(await db.select().from(table), getTableName(table)).toEqual([]);
});

it('stores and reads back fx rates as numbers', async () => {
  const { db } = await testDeps();
  await resetDb(db);
  await db.insert(fxRates).values({ date: '2026-12-04', code: 'RUB', aznPerUnit: 0.020481 });
  expect(await db.select().from(fxRates)).toEqual([{ date: '2026-12-04', code: 'RUB', aznPerUnit: 0.020481 }]);
});

/** The crypto module's job of that name, run the way the job runner runs it. */
async function runCryptoJob(name: string, crypto: Parameters<typeof createCryptoModule>[0]) {
  const modules = testModules({ crypto });
  const deps = moduleDepsOf(await testDeps(), modules);
  const job = modules.find((module) => module.id === 'crypto')!.jobs!.find((candidate) => candidate.name === name)!;
  await job.run(deps);
  return deps;
}

it('testModules keeps the price client inert when a test passes only a queue', async () => {
  const { db } = await testDeps();
  await resetDb(db);
  await seedWallet(db, { tokens: [{ token: 'native', symbol: 'SOL' }] });
  // A real price client would reach for the fetch that testDeps makes throw, and the job would reject.
  await runCryptoJob('price refresh', { queue: { enqueue: vi.fn(), enqueueAll: vi.fn() } });
});

it('testModules keeps the sync queue inert when a test passes only a price client', async () => {
  const { db } = await testDeps();
  await resetDb(db);
  await seedWallet(db, { tokens: [{ token: 'native', symbol: 'SOL' }] });
  const prices = { current: vi.fn(async () => new Map<string, number>()), historical: vi.fn() };
  const select = vi.spyOn(db, 'select');
  await runCryptoJob('wallet sync', { prices });
  // A real queue would list the wallets to sync.
  expect(select).not.toHaveBeenCalled();
  await runCryptoJob('price refresh', { prices });
  expect(prices.current).toHaveBeenCalledTimes(1);
});
