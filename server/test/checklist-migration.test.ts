import { sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations, type Db } from '../src/db/client';
import { freshTestDatabase, migrateThrough } from './migrations';

const NOTE = 'Çay, şəkər\nCall Elvin';
const ITEMS = [
  { id: '11111111-1111-4111-8111-111111111111', createdFor: '2026-12-06', text: 'Call Elvin', done: null, position: 0 },
  {
    id: '22222222-2222-4222-8222-222222222222',
    createdFor: '2026-12-07',
    text: 'Buy tea',
    done: '2026-12-07',
    position: 0,
  },
  { id: '33333333-3333-4333-8333-333333333333', createdFor: '2026-12-08', text: 'Çay, şəkər', done: null, position: 1 },
];

let db: Db;
let pool: Pool;

beforeAll(async () => {
  ({ db, pool } = await freshTestDatabase());
  await migrateThrough(db, '0002_crypto_wallets');
  for (const item of ITEMS) {
    await db.execute(
      sql`insert into day_items (id, created_for, text, completed_on, position)
          values (${item.id}, ${item.createdFor}, ${item.text}, ${item.done}, ${item.position})`,
    );
  }
  await db.execute(sql`insert into day_notes (date, body) values ('2026-12-08', ${NOTE})`);
  await runMigrations(db);
}, 30_000);

afterAll(async () => {
  await pool.end();
});

describe('migration 0003_checklist_templates', () => {
  it('keeps every day item as a one-off and every note as it was', async () => {
    const { rows } = await db.execute(
      sql`select id, created_for::text as created_for, text, completed_on::text as completed_on, position,
                 template_item_id, dropped_at
          from day_items order by created_for`,
    );
    expect(rows).toEqual(
      ITEMS.map((item) => ({
        id: item.id,
        created_for: item.createdFor,
        text: item.text,
        completed_on: item.done,
        position: item.position,
        template_item_id: null,
        dropped_at: null,
      })),
    );

    const notes = await db.execute(sql`select date::text as date, body from day_notes`);
    expect(notes.rows).toEqual([{ date: '2026-12-08', body: NOTE }]);
  });

  it('adds the template tables empty', async () => {
    const { rows } = await db.execute(
      sql`select (select count(*) from checklist_templates)::int as templates,
                 (select count(*) from checklist_template_items)::int as items`,
    );
    expect(rows).toEqual([{ templates: 0, items: 0 }]);
  });
});
