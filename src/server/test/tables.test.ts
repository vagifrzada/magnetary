import { expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { testDeps } from './helpers';

// The only tables every user shares. Everything else is somebody's and must say whose.
const SHARED_TABLES = [
  'auth_links',
  'crypto_day_prices',
  'daily_quotes',
  'fx_rates',
  'sessions',
  'token_meta',
  'users',
  'weather_reports',
];

it('gives every table outside the shared list a user_id that is never null', async () => {
  const { db } = await testDeps();
  const { rows } = await db.execute<{ name: string }>(sql`
    select table_name as name from information_schema.tables t
    where table_schema = 'public' and not exists (
      select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = t.table_name and c.column_name = 'user_id'
        and c.is_nullable = 'NO')
    order by 1`);
  // sessions has its own user_id, so it is not listed here.
  expect(rows.map(({ name }) => name)).toEqual(SHARED_TABLES.filter((name) => name !== 'sessions'));
});
