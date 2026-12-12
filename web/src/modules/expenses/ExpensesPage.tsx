import { monthOf, nextPeriod, previousPeriod } from '@magnetary/shared';
import { useId, useRef, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import { PAGE_TITLE_CLASS, SEGMENTED_CLASS, segmentClass } from '../../components/formControls';
import { PeriodSwitcher } from '../../components/PeriodSwitcher';
import { formatMonthYear } from '../../lib/format';
import { AnalyticsTab } from './analytics/AnalyticsTab';
import { useReloadOnNewDay } from './hooks';
import { MonthBillsTab } from './month/MonthBillsTab';
import { useExpensesMonth } from './useExpensesMonth';

const TABS = [
  { id: 'bills', label: 'Monthly bills' },
  { id: 'analytics', label: 'Analytics' },
] as const;

type TabId = (typeof TABS)[number]['id'];

/** The month's name, with This month, Last month or Next month under it when one applies. */
function MonthLabel({ month, today }: { month: string; today: string }) {
  const current = monthOf(today);
  const note =
    month === current
      ? 'This month'
      : month === previousPeriod('month', current)
        ? 'Last month'
        : month === nextPeriod('month', current)
          ? 'Next month'
          : null;
  return (
    <>
      <span className="block">{formatMonthYear(month)}</span>
      {note !== null && <span className="block text-xs font-normal text-ink/72">{note}</span>}
    </>
  );
}

/** Expenses: a month’s bills to tick off, and where the money went. The tab lives in `?tab=`, the month in `?month=`. */
export function ExpensesPage() {
  const [params, setParams] = useSearchParams();
  const { month, today, state, setMonth } = useExpensesMonth();
  useReloadOnNewDay(today);
  const selected: TabId = params.get('tab') === 'analytics' ? 'analytics' : 'bills';
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const baseId = useId();

  // Each switch is a history entry, so Back returns to the tab that was open. Choosing the open tab only moves
  // focus, and the rest of the query string stays as it is.
  function select(index: number) {
    const tab = TABS[index]!;
    tabRefs.current[index]?.focus();
    if (tab.id === selected) return;
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (tab.id === 'bills') next.delete('tab');
      else next.set('tab', tab.id);
      return next;
    });
  }

  // Arrow keys, Home and End move between the tabs; only the selected one is in the tab order.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = TABS.findIndex((tab) => tab.id === selected);
    const last = TABS.length - 1;
    const target = {
      ArrowRight: current === last ? 0 : current + 1,
      ArrowLeft: current === 0 ? last : current - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    select(target);
  }

  return (
    <div className="flex flex-col gap-5">
      <h1 className={PAGE_TITLE_CLASS}>Expenses</h1>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Expenses" onKeyDown={onKeyDown} className={`${SEGMENTED_CLASS} lg:hidden`}>
          {TABS.map((tab, index) => {
            const active = tab.id === selected;
            return (
              <button
                key={tab.id}
                ref={(element) => {
                  tabRefs.current[index] = element;
                }}
                type="button"
                role="tab"
                id={`${baseId}-${tab.id}`}
                aria-selected={active}
                aria-controls={active ? `${baseId}-panel` : undefined}
                tabIndex={active ? 0 : -1}
                onClick={() => select(index)}
                className={segmentClass(active)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        {/* On the right, also on a desktop where the tabs give way to the sidebar. */}
        <div className="ml-auto">
          <PeriodSwitcher
            label={<MonthLabel month={month} today={today} />}
            previousLabel="Previous month"
            nextLabel="Next month"
            onPrevious={() => setMonth(previousPeriod('month', month))}
            onNext={() => setMonth(nextPeriod('month', month))}
          />
        </div>
      </div>
      <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-${selected}`}>
        <div className="flex flex-col gap-2.5">
          {selected === 'bills' ? (
            <MonthBillsTab month={month} state={state} today={today} />
          ) : (
            <AnalyticsTab month={month} state={state} />
          )}
        </div>
      </div>
    </div>
  );
}
