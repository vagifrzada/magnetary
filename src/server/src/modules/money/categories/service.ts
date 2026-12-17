import type { CategoryKind, CategoryView } from '@magnetary/shared';
import { and, asc, eq } from 'drizzle-orm';
import { mine, type Scope } from '../../scope';
import { categories } from '../schema';
import { toCategoryView } from './view';

/** Every category, archived and system ones included, by position. */
export async function listCategoryViews(scope: Scope): Promise<CategoryView[]> {
  const rows = await scope.db
    .select()
    .from(categories)
    .where(mine(categories, scope))
    .orderBy(asc(categories.position));
  return rows.map(toCategoryView);
}

/** The id of the category with this name and kind, or null. */
export async function categoryIdByName(scope: Scope, name: string, kind: CategoryKind): Promise<string | null> {
  const [row] = await scope.db
    .select({ id: categories.id })
    .from(categories)
    .where(and(mine(categories, scope), eq(categories.name, name), eq(categories.kind, kind)));
  return row?.id ?? null;
}
