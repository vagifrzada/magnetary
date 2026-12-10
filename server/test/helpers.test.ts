import { getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import { dayNotes, fxRates } from '../src/db/schema';
import { resetDb, testDeps } from './helpers';

it('resetDb empties every table', async () => {
  const { db } = await testDeps();
  await db.insert(fxRates).values({ date: '2026-12-04', code: 'USD', aznPerUnit: 1.7 });
  await db.insert(dayNotes).values({ date: '2026-12-08', body: 'Hello' });
  await resetDb(db);
  const tables = Object.values<unknown>(schema).filter((value): value is PgTable => is(value, PgTable));
  expect(tables).toHaveLength(15);
  for (const table of tables) expect(await db.select().from(table), getTableName(table)).toEqual([]);
});

it('stores and reads back fx rates as numbers', async () => {
  const { db } = await testDeps();
  await resetDb(db);
  await db.insert(fxRates).values({ date: '2026-12-04', code: 'RUB', aznPerUnit: 0.020481 });
  expect(await db.select().from(fxRates)).toEqual([{ date: '2026-12-04', code: 'RUB', aznPerUnit: 0.020481 }]);
});
