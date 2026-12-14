import { Link } from 'react-router';
import { PAGE_ACTION_CLASS } from '../../components/formControls';
import { ExpensesHeader } from './ExpensesHeader';
import { useReloadOnNewDay } from './hooks';
import { MonthBillsTab } from './month/MonthBillsTab';
import { useExpensesMonth } from './useExpensesMonth';

/** Monthly bills: every bill of one month, by group, to tick off, with filters and the month's note. `?month=`. */
export function MonthlyBillsPage() {
  const { month, today, state, setMonth } = useExpensesMonth();
  useReloadOnNewDay(today);
  return (
    <div className="flex flex-col gap-5">
      <ExpensesHeader
        title="Monthly bills"
        month={month}
        today={today}
        setMonth={setMonth}
        action={
          <Link to="/expenses/bills" className={PAGE_ACTION_CLASS}>
            All bills
          </Link>
        }
      />
      <MonthBillsTab month={month} state={state} today={today} />
    </div>
  );
}
