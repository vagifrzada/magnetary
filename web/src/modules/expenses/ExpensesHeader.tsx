import { monthOf, nextPeriod, previousPeriod } from '@magnetary/shared';
import type { ReactNode } from 'react';
import { NavLink, useSearchParams } from 'react-router';
import { PAGE_TITLE_CLASS, SEGMENTED_CLASS, segmentClass } from '../../components/formControls';
import { PeriodSwitcher } from '../../components/PeriodSwitcher';
import { formatMonthYear } from '../../lib/format';
import { useT } from '../../lib/i18n';
import { messages } from './messages';

/** The three month pages of Expenses. On a desktop the sidebar lists them, so the switcher is for smaller screens. */
const PAGES = [
  { to: '/expenses', label: 'pageSpending' },
  { to: '/expenses/monthly-bills', label: 'pageBills' },
  { to: '/expenses/analytics', label: 'analytics' },
] as const;

/** The month's name, with This month, Last month or Next month under it when one applies. */
function MonthLabel({ month, today }: { month: string; today: string }) {
  const t = useT(messages);
  const current = monthOf(today);
  const note =
    month === current
      ? t.thisMonth
      : month === previousPeriod('month', current)
        ? t.lastMonth
        : month === nextPeriod('month', current)
          ? t.nextMonth
          : null;
  return (
    <>
      <span className="block">{formatMonthYear(month)}</span>
      {note !== null && <span className="block text-xs font-normal text-ink/72">{note}</span>}
    </>
  );
}

type ExpensesHeaderProps = {
  title: string;
  month: string;
  today: string;
  setMonth: (month: string) => void;
  /** Anything to put beside the title, like a link to All bills. */
  action?: ReactNode;
};

/** A month page's title, the way to the other two (on a phone) and the month switcher. The month goes along. */
export function ExpensesHeader({ title, month, today, setMonth, action }: ExpensesHeaderProps) {
  const t = useT(messages);
  const [params] = useSearchParams();
  const asked = params.get('month');
  const keepMonth = asked === null ? '' : `?month=${asked}`;

  // One row on a desktop: the title, then the action and the month on the right. On a phone the pages come under the
  // title on a line of their own, with the month below them.
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-4">
      <h1 className={`mr-auto ${PAGE_TITLE_CLASS}`}>{title}</h1>
      {action}
      <div className="basis-full lg:hidden">
        <nav aria-label={t.pagesLabel} className={SEGMENTED_CLASS}>
          {PAGES.map((page) => (
            <NavLink
              key={page.to}
              to={`${page.to}${keepMonth}`}
              end
              className={({ isActive }) => `inline-flex items-center ${segmentClass(isActive)}`}
            >
              {t[page.label]}
            </NavLink>
          ))}
        </nav>
      </div>
      <div className="ml-auto lg:ml-0">
        <PeriodSwitcher
          label={<MonthLabel month={month} today={today} />}
          previousLabel={t.previousMonth}
          nextLabel={t.nextMonth}
          onPrevious={() => setMonth(previousPeriod('month', month))}
          onNext={() => setMonth(nextPeriod('month', month))}
        />
      </div>
    </div>
  );
}
