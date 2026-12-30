import { formatMoney, limitState, type CategoryView, type DisplayCurrency } from '@magnetary/shared';
import { useId } from 'react';
import { LimitBar } from '../../../components/LimitBar';
import { useT } from '../../../lib/i18n';
import { useTransactions } from '../../money/public';
import { messages } from '../messages';
import { total } from './amounts';
import { CategoryBadge, categoryTone } from './categoryTones';

export type CategorySum = { id: string; name: string; minor: number | null; count: number };

type WhereItWentProps = {
  month: string;
  /** Biggest first. */
  sums: CategorySum[];
  categories: CategoryView[];
  selected: string | null;
  currency: DisplayCurrency;
  /** A limit is for a whole month of everything, so it is left out while a day or a type narrows the sums. */
  showLimits: boolean;
  onPick: (id: string | null) => void;
};

/** The month by category: one strip of all of them, then a row for each, which filters the page. */
export function WhereItWent({ month, sums, categories, selected, currency, showLimits, onPick }: WhereItWentProps) {
  const t = useT(messages);
  const headingId = useId();
  const drawn = sums.filter(({ minor }) => minor !== null && minor > 0);

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-[26px] bg-white px-2.5 pt-4 pb-2.5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6.5rem)] lg:overflow-y-auto"
    >
      <h2 id={headingId} className="px-2 text-base font-extrabold text-ink">
        {t.whereItWent}
      </h2>
      {drawn.length > 0 && (
        <div aria-hidden="true" className="mx-2 mt-3 flex h-3.5 gap-[3px]">
          {drawn.map(({ id, minor }) => (
            <span
              key={id}
              className={`min-w-1 rounded transition-opacity duration-200 ${categoryTone(id, categories).mark} ${
                selected !== null && selected !== id ? 'opacity-30' : ''
              }`}
              style={{ flex: `${minor} 1 0` }}
            />
          ))}
        </div>
      )}
      <div role="group" aria-label={t.category} className="mt-2 flex flex-col">
        {sums.map(({ id, name, minor }) => {
          const active = selected === id;
          const category = categories.find((candidate) => candidate.id === id);
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => onPick(active ? null : id)}
              className={`flex min-h-12 w-full items-start gap-2.5 rounded-2xl p-2 text-left outline-offset-0 focus-visible:outline-2 focus-visible:outline-teal ${active ? 'bg-mist' : ''}`}
            >
              <CategoryBadge name={name} tone={categoryTone(id, categories)} small />
              <span className="min-w-0 flex-1">
                <span className="flex min-h-8 items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-[15px] font-semibold text-ink">{name}</span>
                  {minor !== null && (
                    <span className="num shrink-0 text-[15px] font-bold text-ink">{formatMoney(minor, currency)}</span>
                  )}
                </span>
                {showLimits && category?.limitMinor != null && category.limitCurrency !== null && (
                  <Limit
                    month={month}
                    categoryId={id}
                    limitMinor={category.limitMinor}
                    limitCurrency={category.limitCurrency}
                    mark={categoryTone(id, categories).mark}
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/**
 * How much of a category's limit is used, in the limit's own currency: the month's list is read in it, which is the list
 * already on the page unless the limit is set in the other currency.
 */
function Limit({
  month,
  categoryId,
  limitMinor,
  limitCurrency,
  mark,
}: {
  month: string;
  categoryId: string;
  limitMinor: number;
  limitCurrency: DisplayCurrency;
  mark: string;
}) {
  const t = useT(messages);
  const list = useTransactions({ month, kind: 'expense' }, limitCurrency);
  const used =
    list.data === undefined || list.isPlaceholderData
      ? null
      : total(list.data.filter((row) => row.categoryId === categoryId));
  if (used === null) return null;

  const limit = formatMoney(limitMinor, limitCurrency);
  const over = limitState(used, limitMinor) === 'over';
  return (
    <span className="block pb-1">
      {/* The line under the bar says the same in words. */}
      <span aria-hidden="true">
        <LimitBar spentMinor={used} limitMinor={limitMinor} label={limit} fill={mark} slim />
      </span>
      <span className={`num mt-1 block text-xs ${over ? 'font-semibold text-pomegranate' : 'text-ink/72'}`}>
        {used > limitMinor
          ? t.limitOver(formatMoney(used - limitMinor, limitCurrency))
          : t.limitLeft(formatMoney(limitMinor - used, limitCurrency), limit)}
      </span>
    </span>
  );
}
