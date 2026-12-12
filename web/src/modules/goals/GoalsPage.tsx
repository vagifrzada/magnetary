import { isPeriodKey, nextPeriod, periodKey, previousPeriod, type GoalKind } from '@board/shared';
import { useId, useRef, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import { PeriodSwitcher } from '../../components/PeriodSwitcher';
import { useToday } from '../../lib/useToday';
import { formatPeriod, relativePeriod } from './format';
import { GoalList } from './GoalList';

const TABS = [
  { kind: 'week', label: 'This week' },
  { kind: 'month', label: 'This month' },
  { kind: 'year', label: 'This year' },
] as const satisfies readonly { kind: GoalKind; label: string }[];

/** The tab in `?tab=`; week has no parameter, and anything unknown is week too. */
function tabOf(value: string | null): GoalKind {
  return TABS.find((tab) => tab.kind === value)?.kind ?? 'week';
}

/**
 * Goals for a week, a month or a year. The address is `?tab=month|year&period=<key>`: no tab means the week, and a
 * missing or invalid period, or one of another kind, means the current period. `period` is dropped when it is the current one.
 */
export function GoalsPage() {
  const [params, setParams] = useSearchParams();
  const today = useToday().date;
  const kind = tabOf(params.get('tab'));
  const current = periodKey(kind, today);
  const requested = params.get('period');
  const period = requested !== null && isPeriodKey(kind, requested) ? requested : current;
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const baseId = useId();

  // Each switch and each step is a history entry, so Back returns to where the page was.
  function go(nextKind: GoalKind, nextKey: string) {
    const next = new URLSearchParams();
    if (nextKind !== 'week') next.set('tab', nextKind);
    if (nextKey !== periodKey(nextKind, today)) next.set('period', nextKey);
    setParams(next);
  }

  // Choosing the open tab only moves focus.
  function select(index: number) {
    const tab = TABS[index]!;
    tabRefs.current[index]?.focus();
    if (tab.kind !== kind) go(tab.kind, periodKey(tab.kind, today));
  }

  // Arrow keys, Home and End move between the tabs; only the selected one is in the tab order.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const here = TABS.findIndex((tab) => tab.kind === kind);
    const last = TABS.length - 1;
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

  const relative = relativePeriod(kind, period, today);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ink">Goals</h1>
      <div
        role="tablist"
        aria-label="Goal period"
        onKeyDown={onKeyDown}
        className="flex gap-1 rounded-full bg-white p-1"
      >
        {TABS.map((tab, index) => {
          const active = tab.kind === kind;
          return (
            <button
              key={tab.kind}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`${baseId}-${tab.kind}`}
              aria-selected={active}
              aria-controls={active ? `${baseId}-panel` : undefined}
              tabIndex={active ? 0 : -1}
              onClick={() => select(index)}
              className={`min-h-11 flex-1 rounded-full px-2 text-base font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal ${
                active ? 'bg-ink text-white' : 'text-ink'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-${kind}`} className="flex flex-col gap-4">
        <PeriodSwitcher
          previousLabel={`Previous ${kind}`}
          nextLabel={`Next ${kind}`}
          onPrevious={() => go(kind, previousPeriod(kind, period))}
          onNext={() => go(kind, nextPeriod(kind, period))}
          label={
            <h2>
              {formatPeriod(kind, period)}
              {relative && <span className="block text-sm font-medium text-ink/72">{relative}</span>}
            </h2>
          }
        />
        <GoalList key={kind + period} kind={kind} period={period} today={today} />
      </div>
    </div>
  );
}
