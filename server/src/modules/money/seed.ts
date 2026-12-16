import { and, eq, max, ne } from 'drizzle-orm';
import { mine, type Scope } from '../scope';
import { categories } from './schema';

const DEFAULT_CATEGORIES: { kind: 'expense' | 'income'; names: string[] }[] = [
  {
    kind: 'expense',
    names: [
      'Groceries',
      'Eating out',
      'Transportation',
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

/**
 * One user's categories. Safe to run on every boot, and never undoes the user's renames or deletions. It always makes
 * sure the system category exists (found by kind, so a rename is kept). The default expense and income categories are
 * added only on a first install: while the user has no expense or income category at all.
 */
export async function seedCategories(scope: Scope): Promise<void> {
  await scope.db.transaction(async (tx) => {
    const [owned] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(and(mine(categories, scope), ne(categories.kind, 'system')))
      .limit(1);
    const [system] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(and(mine(categories, scope), eq(categories.kind, 'system')));
    const [last] = await tx
      .select({ position: max(categories.position) })
      .from(categories)
      .where(mine(categories, scope));

    let position = (last?.position ?? -1) + 1;
    const rows: (typeof categories.$inferInsert)[] = owned
      ? []
      : DEFAULT_CATEGORIES.flatMap(({ kind, names }) =>
          names.map((name) => ({ userId: scope.userId, name, kind, position: position++ })),
        );
    if (!system) rows.push({ userId: scope.userId, name: SYSTEM_CATEGORY, kind: 'system', position: position++ });
    if (rows.length === 0) return;

    await tx.insert(categories).values(rows);
  });
}

/** The id of the system category that holds amounts nobody categorized. */
export async function getUnrecordedId(scope: Scope): Promise<string> {
  const [row] = await scope.db
    .select({ id: categories.id })
    .from(categories)
    .where(and(mine(categories, scope), eq(categories.kind, 'system')));
  if (!row) throw new Error('The Unrecorded category is missing. Run npm run seed -w server.');
  return row.id;
}
