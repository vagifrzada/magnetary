import { sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations, type Db } from '../src/db/client';
import { freshTestDatabase, migrateThrough } from './migrations';

const CATEGORY = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const WALLET = '33333333-3333-4333-8333-333333333333';
const BILL = '44444444-4444-4444-8444-444444444444';
const SECOND = '55555555-5555-4555-8555-555555555555';

let db: Db;
let pool: Pool;

const rows = async (query: ReturnType<typeof sql>) => (await db.execute(query)).rows;

beforeAll(async () => {
  ({ db, pool } = await freshTestDatabase());
  await migrateThrough(db, '0019_weather_reports');
  await db.execute(sql`insert into categories (id, name, kind) values (${CATEGORY}, 'Groceries', 'expense')`);
  await db.execute(
    sql`insert into accounts (id, name, type, currency, opening_balance_minor, opened_on)
        values (${ACCOUNT}, 'Cash', 'cash', 'AZN', 1000, '2026-12-01'),
               (${WALLET}, 'Hot SOL', 'wallet', 'USD', 0, '2026-12-01')`,
  );
  await db.execute(sql`insert into wallets (account_id, family, address) values (${WALLET}, 'solana', 'addr1')`);
  await db.execute(
    sql`insert into transactions (account_id, kind, amount_minor, category_id, date)
        values (${ACCOUNT}, 'expense', -250, ${CATEGORY}, '2026-12-05')`,
  );
  await db.execute(
    sql`insert into bills (id, name, amount_minor, currency, category_id, account_id, cadence, due_day)
        values (${BILL}, 'Internet', 3000, 'AZN', ${CATEGORY}, ${ACCOUNT}, 'monthly', 5)`,
  );
  await db.execute(
    sql`insert into month_bills (month, bill_id, name, amount_minor, currency, category_id, due_date)
        values ('2026-12', ${BILL}, 'Internet', 3000, 'AZN', ${CATEGORY}, '2026-12-05')`,
  );
  await db.execute(sql`insert into day_notes (date, body) values ('2026-12-05', 'Note')`);
  await db.execute(
    sql`insert into networth_snapshots (date, total_usd_minor, banks_usd_minor, crypto_usd_minor) values ('2026-12-05', 1, 1, 0)`,
  );
  await db.execute(
    sql`insert into sessions (token_hash, password_fingerprint, expires_at) values ('h', 'f', now() + interval '1 day')`,
  );
  await runMigrations(db);
}, 30_000);

afterAll(async () => {
  await pool.end();
});

describe('migration 0020_users', () => {
  it('makes one admin, waiting for bootstrapOwner, and hands it every existing row', async () => {
    const users = await rows(sql`select id, email, role, password_hash from users`);
    expect(users).toEqual([
      { id: expect.any(String), email: 'owner@magnetary.local', role: 'admin', password_hash: '' },
    ]);
    const owner = users[0]!.id;
    for (const table of [
      'categories',
      'accounts',
      'wallets',
      'transactions',
      'bills',
      'month_bills',
      'day_notes',
      'networth_snapshots',
    ]) {
      const owners = await rows(sql`select distinct user_id from ${sql.identifier(table)}`);
      expect([table, owners]).toEqual([table, [{ user_id: owner }]]);
    }
    expect(await rows(sql`select user_id from user_settings`)).toEqual([{ user_id: owner }]);
  });

  it('ends the sessions that belonged to nobody', async () => {
    expect(await rows(sql`select id from sessions`)).toEqual([]);
  });

  it('keeps category names unique per user, not across users', async () => {
    await db.execute(
      sql`insert into users (id, email, name, password_hash, role) values (${SECOND}, 'b@test.local', 'B', 'x', 'member')`,
    );
    await db.execute(sql`insert into categories (user_id, name, kind) values (${SECOND}, 'Groceries', 'expense')`);
    const [owner] = await rows(sql`select id from users where role = 'admin'`);
    await expect(
      db.execute(sql`insert into categories (user_id, name, kind) values (${owner!.id}, 'Groceries', 'expense')`),
    ).rejects.toMatchObject({ cause: { code: '23505' } });
  });

  it('refuses a row that points at another user’s account', async () => {
    await expect(
      db.execute(
        sql`insert into transactions (user_id, account_id, kind, amount_minor, date)
            values (${SECOND}, ${ACCOUNT}, 'income', 100, '2026-12-06')`,
      ),
    ).rejects.toMatchObject({ cause: { code: '23503' } });
  });

  it('keeps the account when a bill’s account is deleted, and only nulls the account', async () => {
    await db.execute(sql`delete from month_bills`);
    await db.execute(sql`delete from transactions`);
    await db.execute(sql`delete from accounts where id = ${ACCOUNT}`);
    const [bill] = await rows(sql`select account_id, user_id from bills where id = ${BILL}`);
    expect(bill).toEqual({ account_id: null, user_id: expect.any(String) });
  });
});
