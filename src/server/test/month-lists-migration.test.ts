import { sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations, type Db } from '../src/db/client';
import { fixedClock } from '../src/clock';
import { users } from '../src/db/schema';
import { monthFor } from '../src/modules/expenses/months/service';
import { freshTestDatabase, migrateThrough } from './migrations';

const CATEGORY = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const D = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const E = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const F = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const G = '99999999-9999-4999-8999-999999999999';

let db: Db;
let pool: Pool;

async function pay(bill: string | null, month: string, date: string): Promise<void> {
  await db.execute(
    sql`insert into transactions (account_id, kind, amount_minor, category_id, date, note, bill_id, bill_month)
        values (${ACCOUNT}, 'expense', -1000, ${CATEGORY}, ${date}, 'paid', ${bill}, ${bill === null ? null : month})`,
  );
}

beforeAll(async () => {
  ({ db, pool } = await freshTestDatabase());
  await migrateThrough(db, '0006_expenses_drop_bill_active');
  await db.execute(sql`insert into categories (id, name, kind) values (${CATEGORY}, 'Housing', 'expense')`);
  await db.execute(
    sql`insert into accounts (id, name, type, currency, opening_balance_minor, opened_on)
        values (${ACCOUNT}, 'Cash USD', 'cash', 'USD', 0, '2026-01-01')`,
  );
  await db.execute(
    sql`insert into bills (id, name, amount_minor, currency, category_id, cadence, due_day, due_month, active_from, archived_at)
        values (${A}, 'A', 1000, 'USD', ${CATEGORY}, 'monthly', 31, null, '2026-10-01', null),
               (${B}, 'B', 2000, 'USD', ${CATEGORY}, 'yearly', 15, 11, '2026-10-01', null),
               (${C}, 'C', 3000, 'USD', ${CATEGORY}, 'monthly', 5, null, null, null),
               (${D}, 'D', 4000, 'USD', ${CATEGORY}, 'monthly', 10, null, '2026-10-01', now()),
               (${E}, 'E', 5000, 'USD', ${CATEGORY}, 'monthly', 3, null, '2026-11-01', null),
               (${F}, 'F', 6000, 'USD', ${CATEGORY}, 'monthly', 4, null, '2027-01-01', null),
               (${G}, 'G', 7000, 'USD', ${CATEGORY}, 'monthly', 6, null, '2026-10-01', now())`,
  );
  await pay(A, '2026-10', '2026-10-31');
  await pay(A, '2026-11', '2026-11-30');
  await pay(C, '2026-11', '2026-11-05');
  await pay(G, '2026-11', '2026-11-06');
  await pay(null, '2026-11', '2026-11-20');
  await runMigrations(db);
}, 30_000);

afterAll(async () => {
  await pool.end();
});

async function rowsOf(month: string) {
  const { rows } = await db.execute(
    sql`select b.name as bill, m.name, m.amount_minor, m.currency, m.category_id, m.due_date::text as due_date,
               (select count(*)::int from transactions t where t.month_bill_id = m.id) as payments
        from month_bills m join bills b on b.id = m.bill_id
        where m.month = ${month} order by m.due_date, m.name`,
  );
  return rows;
}

describe('the month lists migration', () => {
  it('stores a list for every month with a paid bill, as the checklist showed it, plus paid bills now off or archived', async () => {
    expect(await rowsOf('2026-10')).toEqual([
      expect.objectContaining({
        bill: 'A',
        name: 'A',
        amount_minor: '1000',
        currency: 'USD',
        category_id: CATEGORY,
        due_date: '2026-10-31',
        payments: 1,
      }),
    ]);
    expect((await rowsOf('2026-11')).map((row) => [row.bill, row.due_date, row.payments])).toEqual([
      ['E', '2026-11-03', 0],
      ['C', '2026-11-05', 1],
      ['G', '2026-11-06', 1],
      ['B', '2026-11-15', 0],
      ['A', '2026-11-30', 1],
    ]);
    const { rows } = await db.execute(sql`select distinct month from month_bills order by month`);
    expect(rows.map((row) => row.month)).toEqual(['2026-10', '2026-11']);
    const { rows: archived } = await db.execute(sql`select 1 from month_bills where bill_id = ${D}`);
    expect(archived).toEqual([]);
    const { rows: later } = await db.execute(sql`select 1 from month_bills where bill_id = ${F}`);
    expect(later).toEqual([]);
  });

  it('links every bill payment to its month’s row and leaves other expenses alone', async () => {
    const { rows } = await db.execute(
      sql`select t.bill_id, t.bill_month, m.bill_id as row_bill, m.month as row_month
          from transactions t left join month_bills m on m.id = t.month_bill_id
          order by t.date`,
    );
    expect(rows).toEqual([
      { bill_id: A, bill_month: '2026-10', row_bill: A, row_month: '2026-10' },
      { bill_id: C, bill_month: '2026-11', row_bill: C, row_month: '2026-11' },
      { bill_id: G, bill_month: '2026-11', row_bill: G, row_month: '2026-11' },
      { bill_id: null, bill_month: null, row_bill: null, row_month: null },
      { bill_id: A, bill_month: '2026-11', row_bill: A, row_month: '2026-11' },
    ]);
  });

  it('fills the current month on its first read', async () => {
    // The migration hands every old row to the one owner it creates.
    const [owner] = await db.select({ id: users.id }).from(users);
    const scope = { db, userId: owner!.id, clock: fixedClock('2026-12-08') };
    const view = await monthFor(scope, '2026-12', '2026-12-08');
    expect(view.bills.map((bill) => [bill.name, bill.dueDate, bill.preview])).toEqual([
      ['E', '2026-12-03', false],
      ['A', '2026-12-31', false],
    ]);
    const { rows } = await db.execute(sql`select name from month_bills where month = '2026-12' order by due_date`);
    expect(rows).toEqual([{ name: 'E' }, { name: 'A' }]);
  });
});
