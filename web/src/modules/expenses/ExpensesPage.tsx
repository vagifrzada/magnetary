import { monthOf, nextPeriod, previousPeriod } from '@board/shared';
import { useId, useRef, type KeyboardEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { SECONDARY_BUTTON_CLASS } from '../../components/formControls';
import { PeriodSwitcher } from '../../components/PeriodSwitcher';
import { formatMonthYear } from '../../lib/format';
import { BillsChecklist } from './BillsChecklist';
import { AnalyticsTab } from './analytics/AnalyticsTab';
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

/** Expenses: this month’s bills to tick off, and where the money went. The tab lives in `?tab=`. */
export function ExpensesPage() {
  const [params, setParams] = useSearchParams();
  const { month, today, state, setMonth } = useExpensesMonth();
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
    <div className="flex flex-col gap-6">
      <h1 className="text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ink">Expenses</h1>
      <div role="tablist" aria-label="Expenses" onKeyDown={onKeyDown} className="flex gap-1 rounded-full bg-white p-1">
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
              className={`min-h-11 flex-1 rounded-full px-4 text-base font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal ${
                active ? 'bg-ink text-white' : 'text-ink'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-${selected}`}>
        {selected === 'bills' ? (
          <div className="flex flex-col gap-2.5">
            <BillsChecklist month={monthOf(today)} today={today} />
            <Link to="/expenses/bills" className={`inline-flex items-center self-start ${SECONDARY_BUTTON_CLASS}`}>
              All bills
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <PeriodSwitcher
              label={<MonthLabel month={month} today={today} />}
              previousLabel="Previous month"
              nextLabel="Next month"
              onPrevious={() => setMonth(previousPeriod('month', month))}
              onNext={() => setMonth(nextPeriod('month', month))}
            />
            <AnalyticsTab month={month} state={state} />
          </div>
        )}
      </div>
    </div>
  );
}
