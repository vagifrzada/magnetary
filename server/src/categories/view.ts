import type { CategoryView } from '@board/shared';
import type { categories } from '../db/schema';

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
