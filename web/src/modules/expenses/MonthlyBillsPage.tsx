import { Link } from 'react-router';
import { PAGE_ACTION_CLASS } from '../../components/formControls';
import { useT } from '../../lib/i18n';
import { ExpensesHeader } from './ExpensesHeader';
import { useReloadOnNewDay } from './hooks';
import { messages } from './messages';
import { MonthBillsTab } from './month/MonthBillsTab';
import { useExpensesMonth } from './useExpensesMonth';

/** Monthly bills: every bill of one month, by group, to tick off, with filters and the month's note. `?month=`. */
export function MonthlyBillsPage() {
  const t = useT(messages);
  const { month, today, state, setMonth } = useExpensesMonth();
  useReloadOnNewDay(today);
  return (
    <div className="flex flex-col gap-5">
      <ExpensesHeader
        title={t.monthlyBills}
        month={month}
        today={today}
        setMonth={setMonth}
        action={
          <Link to="/expenses/bills" className={PAGE_ACTION_CLASS}>
            {t.allBills}
          </Link>
        }
      />
      <MonthBillsTab month={month} state={state} today={today} />
    </div>
  );
}
