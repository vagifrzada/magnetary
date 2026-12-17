import { sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations, type Db } from '../src/db/client';
import { freshTestDatabase, migrateThrough } from './migrations';

const CATEGORY = '11111111-1111-4111-8111-111111111111';
const ACTIVE_BILL = '22222222-2222-4222-8222-222222222222';
const PAUSED_BILL = '33333333-3333-4333-8333-333333333333';

let db: Db;
let pool: Pool;

beforeAll(async () => {
  ({ db, pool } = await freshTestDatabase());
  await migrateThrough(db, '0004_goals_table');
  await db.execute(sql`insert into categories (id, name, kind) values (${CATEGORY}, 'Housing', 'expense')`);
  await db.execute(
    sql`insert into bills (id, name, amount_minor, currency, category_id, cadence, due_day, active, created_at)
        values (${ACTIVE_BILL}, 'Rent', 80000, 'AZN', ${CATEGORY}, 'monthly', 1, true, '2026-11-20T10:00:00Z'),
               (${PAUSED_BILL}, 'Gym', 5000, 'AZN', ${CATEGORY}, 'monthly', 5, false, '2026-11-21T10:00:00Z')`,
  );
  await runMigrations(db);
}, 30_000);

afterAll(async () => {
  await pool.end();
});

describe('the bills migrations', () => {
  it('starts an active bill from the month it was created and leaves a paused one off', async () => {
    const { rows } = await db.execute(
      sql`select id, active_from::text as active_from, archived_at from bills order by name desc`,
    );
    expect(rows).toEqual([
      { id: ACTIVE_BILL, active_from: '2026-11-01', archived_at: null },
      { id: PAUSED_BILL, active_from: null, archived_at: null },
    ]);
  });

  it('drops the active column', async () => {
    const { rows } = await db.execute(
      sql`select column_name from information_schema.columns where table_name = 'bills' order by column_name`,
    );
    const columns = rows.map((row) => row.column_name);
    expect(columns).not.toContain('active');
    expect(columns).toEqual(expect.arrayContaining(['active_from', 'archived_at']));
  });
});
