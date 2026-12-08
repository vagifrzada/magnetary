import { pathToFileURL } from 'node:url';
import { eq } from 'drizzle-orm';
import type { CategoryKind } from '@board/shared';
import { loadConfig } from '../config';
import { createDb, type Db } from './client';
import { categories } from './schema';

const DEFAULT_CATEGORIES: { kind: CategoryKind; names: string[] }[] = [
  {
    kind: 'expense',
    names: [
      'Groceries',
      'Eating out',
      'Transport',
      'Housing & utilities',
      'Subscriptions',
      'Health',
      'Shopping',
      'Entertainment',
      'Travel',
      'Gifts',
      'Fees & taxes',
      'Other',
    ],
  },
  { kind: 'income', names: ['Salary', 'Business', 'Crypto income', 'Other income'] },
  { kind: 'system', names: ['Unrecorded'] },
];

/** Inserts the default categories that don't exist yet, by name. Safe to run any number of times. */
export async function seedDefaults(db: Db): Promise<void> {
  let position = 0;
  const rows = DEFAULT_CATEGORIES.flatMap(({ kind, names }) =>
    names.map((name) => ({ name, kind, position: position++ })),
  );
  await db.insert(categories).values(rows).onConflictDoNothing({ target: categories.name });
}

/** The id of the system category that holds amounts nobody categorised. */
export async function getUnrecordedId(db: Db): Promise<string> {
  const [row] = await db.select({ id: categories.id }).from(categories).where(eq(categories.kind, 'system'));
  if (!row) throw new Error('The Unrecorded category is missing. Run npm run seed -w server.');
  return row.id;
}

// `npm run seed -w server`: seeds DATABASE_URL. Importing this module for its functions does nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { db, pool } = createDb(loadConfig().databaseUrl);
  try {
    await seedDefaults(db);
    console.log('Default categories seeded.');
  } finally {
    await pool.end();
  }
}
