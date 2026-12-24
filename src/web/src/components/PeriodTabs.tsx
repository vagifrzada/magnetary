import { useRef, type KeyboardEvent } from 'react';
import type { WeekMonthYear } from '../lib/periodLabel';
import { SEGMENTED_CLASS, segmentClass } from './formControls';

const WEEK_MONTH_YEAR: readonly WeekMonthYear[] = ['week', 'month', 'year'];

type PeriodTabsProps<K extends string> = {
  value: K;
  labels: Record<K, string>;
  /** The tabs in order; Week, Month and Year when left out. */
  kinds?: readonly K[];
  /** Names the tab list for a screen reader. */
  label: string;
  /** Ids: each tab is `<idBase>-<kind>` and controls the panel `<idBase>-panel`, which the page renders. */
  idBase: string;
  onSelect: (kind: K) => void;
};

/**
 * Week | Month | Year (or `kinds`) as a segmented tab list. Arrow keys, Home and End move between the tabs; only the selected one
 * is in the tab order, and choosing the open tab only moves focus.
 */
export function PeriodTabs<K extends string = WeekMonthYear>({
  value,
  labels,
  kinds = WEEK_MONTH_YEAR as readonly string[] as readonly K[],
  label,
  idBase,
  onSelect,
}: PeriodTabsProps<K>) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function select(index: number) {
    const kind = kinds[index]!;
    tabRefs.current[index]?.focus();
    if (kind !== value) onSelect(kind);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const here = kinds.indexOf(value);
    const last = kinds.length - 1;
    const target = {
      ArrowRight: here === last ? 0 : here + 1,
      ArrowLeft: here === 0 ? last : here - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    select(target);
  }

  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className={SEGMENTED_CLASS}>
      {kinds.map((kind, index) => {
        const active = kind === value;
        return (
          <button
            key={kind}
            ref={(element) => {
              tabRefs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`${idBase}-${kind}`}
            aria-selected={active}
            aria-controls={active ? `${idBase}-panel` : undefined}
            tabIndex={active ? 0 : -1}
            onClick={() => select(index)}
            className={segmentClass(active)}
          >
            {labels[kind]}
          </button>
        );
      })}
    </div>
  );
}
