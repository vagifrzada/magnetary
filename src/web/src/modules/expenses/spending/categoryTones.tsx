import type { CategoryView } from '@magnetary/shared';
import { dateLocale } from '../../../lib/i18n';

/** How one category is painted: its round badge, and its mark in the strip and the limit bar (white surfaces only). */
export type CategoryTone = { badge: string; mark: string };

const TONES: readonly CategoryTone[] = [
  { badge: 'bg-mint text-ink', mark: 'bg-mint-deep' },
  { badge: 'bg-butter text-ink', mark: 'bg-butter-deep' },
  { badge: 'bg-blush text-ink', mark: 'bg-blush-deep' },
  { badge: 'bg-lilac text-ink', mark: 'bg-lilac-deep' },
  { badge: 'bg-teal text-white', mark: 'bg-teal' },
  { badge: 'bg-track text-ink', mark: 'bg-slate' },
  { badge: 'bg-ink text-white', mark: 'bg-ink' },
];

const NO_TONE: CategoryTone = { badge: 'text-ink ring-1 ring-inset ring-ink/25', mark: 'bg-ink/25' };

/**
 * A category's tone follows its place in Settings, not what it cost, so it keeps its color from month to month and under
 * any filter. Past seven categories the tones repeat; the name is always beside the color.
 */
export function categoryTone(id: string | null, categories: readonly CategoryView[]): CategoryTone {
  const index = categories.findIndex((category) => category.id === id);
  return index < 0 ? NO_TONE : TONES[index % TONES.length]!;
}

/** A category's coin: its first letter (or emoji) on its tone. The name stands beside it, so it is only decoration. */
export function CategoryBadge({ name, tone, small = false }: { name: string; tone: CategoryTone; small?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full font-extrabold ${small ? 'size-8 text-[13px]' : 'size-10 text-base'} ${tone.badge}`}
    >
      {[...name][0]?.toLocaleUpperCase(dateLocale())}
    </span>
  );
}
