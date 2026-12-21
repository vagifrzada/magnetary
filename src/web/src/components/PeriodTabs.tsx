import { useRef, type KeyboardEvent } from 'react';
import type { WeekMonthYear } from '../lib/periodLabel';
import { SEGMENTED_CLASS, segmentClass } from './formControls';

const KINDS: readonly WeekMonthYear[] = ['week', 'month', 'year'];

type PeriodTabsProps = {
  value: WeekMonthYear;
  labels: Record<WeekMonthYear, string>;
  /** Names the tab list for a screen reader. */
  label: string;
  /** Ids: each tab is `<idBase>-<kind>` and controls the panel `<idBase>-panel`, which the page renders. */
  idBase: string;
  onSelect: (kind: WeekMonthYear) => void;
};

/**
 * Week | Month | Year as a segmented tab list. Arrow keys, Home and End move between the tabs; only the selected one
 * is in the tab order, and choosing the open tab only moves focus.
 */
export function PeriodTabs({ value, labels, label, idBase, onSelect }: PeriodTabsProps) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function select(index: number) {
    const kind = KINDS[index]!;
    tabRefs.current[index]?.focus();
    if (kind !== value) onSelect(kind);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const here = KINDS.indexOf(value);
    const last = KINDS.length - 1;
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
      {KINDS.map((kind, index) => {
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
