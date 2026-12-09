import { eq, max, ne } from 'drizzle-orm';
import type { Db } from './client';
import { bills, categories } from './schema';

const DEFAULT_CATEGORIES: { kind: 'expense' | 'income'; names: string[] }[] = [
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
];

const SYSTEM_CATEGORY = 'Unrecorded';

const DEFAULT_BILLS = [
  { name: 'Claude', amountMinor: 10000 },
  { name: 'Spotify', amountMinor: 750 },
];

/**
 * Safe to run on every boot, and never undoes the owner's renames or deletions. It always makes sure the system
 * category exists (found by kind, so a rename is kept). The default expense and income categories, and the default
 * bills (monthly, due on the 1st, in USD, in Subscriptions, no account), are added only on a first install: while
 * there is no expense or income category at all.
 */
export async function seedDefaults(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    const [owned] = await tx.select({ id: categories.id }).from(categories).where(ne(categories.kind, 'system')).limit(1);
    const [system] = await tx.select({ id: categories.id }).from(categories).where(eq(categories.kind, 'system'));
    const [last] = await tx.select({ position: max(categories.position) }).from(categories);

    let position = (last?.position ?? -1) + 1;
    const rows: (typeof categories.$inferInsert)[] = owned
      ? []
      : DEFAULT_CATEGORIES.flatMap(({ kind, names }) => names.map((name) => ({ name, kind, position: position++ })));
    if (!system) rows.push({ name: SYSTEM_CATEGORY, kind: 'system', position: position++ });
    if (rows.length === 0) return;

    const inserted = await tx.insert(categories).values(rows).returning({ id: categories.id, name: categories.name });
    const subscriptions = inserted.find((row) => row.name === 'Subscriptions');
    if (owned || !subscriptions) return;
    await tx.insert(bills).values(
      DEFAULT_BILLS.map((bill) => ({
        ...bill,
        currency: 'USD' as const,
        categoryId: subscriptions.id,
        cadence: 'monthly' as const,
        dueDay: 1,
      })),
    );
  });
}

/** The id of the system category that holds amounts nobody categorised. */
export async function getUnrecordedId(db: Db): Promise<string> {
  const [row] = await db.select({ id: categories.id }).from(categories).where(eq(categories.kind, 'system'));
  if (!row) throw new Error('The Unrecorded category is missing. Run npm run seed -w server.');
  return row.id;
}
