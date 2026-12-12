import type { CategoryView } from '@magnetary/shared';
import type { categories } from '../schema';

export function toCategoryView(row: typeof categories.$inferSelect): CategoryView {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    limitMinor: row.limitMinor,
    limitCurrency: row.limitCurrency,
    position: row.position,
    archived: row.archived,
  };
}
