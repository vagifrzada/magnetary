import type { CategoryKind, CategoryView } from '@magnetary/shared';
import { and, asc, eq } from 'drizzle-orm';
import type { DbExecutor } from '../accounts/service';
import { categories } from '../schema';
import { toCategoryView } from './view';

/** Every category, archived and system ones included, by position. */
export async function listCategoryViews(db: DbExecutor): Promise<CategoryView[]> {
  const rows = await db.select().from(categories).orderBy(asc(categories.position));
  return rows.map(toCategoryView);
}

/** The id of the category with this name and kind, or null. */
export async function categoryIdByName(db: DbExecutor, name: string, kind: CategoryKind): Promise<string | null> {
  const [row] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.name, name), eq(categories.kind, kind)));
  return row?.id ?? null;
}
