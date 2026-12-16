import type { CategoryView, TransactionView } from '@magnetary/shared';
import { useTags } from '../hooks';

/**
 * What a row carries besides its main category, in its details line: the extra categories as outlined chips, then the
 * tags as teal #chips. A category or tag that is gone is left out. The tags are only asked for when the row has some.
 */
export function RowChips({
  row,
  categories,
}: {
  row: Pick<TransactionView, 'extraCategoryIds' | 'tagIds'>;
  categories: readonly CategoryView[];
}) {
  const tags = useTags({ enabled: row.tagIds.length > 0 });
  const extras = row.extraCategoryIds.flatMap((id) => categories.find((category) => category.id === id) ?? []);
  const named = row.tagIds.flatMap((id) => tags.data?.find((tag) => tag.id === id) ?? []);
  return (
    <>
      {extras.map((category) => (
        <span
          key={category.id}
          className="flex max-w-full min-w-0 items-center rounded-full px-2 py-0.5 text-xs font-medium text-ink ring-1 ring-ink/15 ring-inset"
        >
          <span className="truncate">{category.name}</span>
        </span>
      ))}
      {named.map((tag) => (
        <span
          key={tag.id}
          className="flex max-w-full min-w-0 items-center rounded-full bg-teal/[0.08] px-2 py-0.5 text-xs font-semibold text-teal"
        >
          <span className="truncate">#{tag.name}</span>
        </span>
      ))}
    </>
  );
}
