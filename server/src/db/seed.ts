import { eq, inArray } from 'drizzle-orm';
import type { CategoryKind } from '@board/shared';
import type { Db } from './client';
import { bills, categories } from './schema';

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

const DEFAULT_BILLS = [
  { name: 'Claude', amountMinor: 10000 },
  { name: 'Spotify', amountMinor: 750 },
];

/**
 * Inserts the default categories, then the default bills (monthly, due on the 1st, in USD, in
 * Subscriptions, no account), each only if it doesn't exist yet by name. Safe to run any number of times.
 */
export async function seedDefaults(db: Db): Promise<void> {
  let position = 0;
  const rows = DEFAULT_CATEGORIES.flatMap(({ kind, names }) =>
    names.map((name) => ({ name, kind, position: position++ })),
  );
  await db.transaction(async (tx) => {
    await tx.insert(categories).values(rows).onConflictDoNothing({ target: categories.name });
    const [subscriptions] = await tx.select({ id: categories.id }).from(categories).where(eq(categories.name, 'Subscriptions'));
    const existing = await tx
      .select({ name: bills.name })
      .from(bills)
      .where(inArray(bills.name, DEFAULT_BILLS.map((bill) => bill.name)));
    const taken = new Set(existing.map((bill) => bill.name));
    const missing = DEFAULT_BILLS.filter((bill) => !taken.has(bill.name));
    if (missing.length === 0) return;
    await tx.insert(bills).values(
      missing.map((bill) => ({
        ...bill,
        currency: 'USD' as const,
        categoryId: subscriptions!.id,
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
