import type { CategoryView } from '@magnetary/shared';
import { tr } from '../../lib/i18n';
import { messages } from './messages';

export type Grouped<T> = { categoryId: string; label: string; items: T[] };

/**
 * Bills under their spending category, in the categories' own order (as in Settings), with any whose category isn't
 * known last under Other. Each group keeps the bills in the order they came.
 */
export function groupByCategory<T extends { categoryId: string }>(
  items: T[],
  categories: CategoryView[],
): Grouped<T>[] {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = byId.has(item.categoryId) ? item.categoryId : '';
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const rank = (id: string) => byId.get(id)?.position ?? Number.MAX_SAFE_INTEGER;
  return [...groups]
    .sort(([a], [b]) => rank(a) - rank(b) || (byId.get(a)?.name ?? '').localeCompare(byId.get(b)?.name ?? ''))
    .map(([categoryId, grouped]) => ({
      categoryId,
      label: byId.get(categoryId)?.name ?? tr(messages).other,
      items: grouped,
    }));
}
