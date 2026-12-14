import { AnalyticsTab } from './analytics/AnalyticsTab';
import { ExpensesHeader } from './ExpensesHeader';
import { useReloadOnNewDay } from './hooks';
import { useExpensesMonth } from './useExpensesMonth';

/** Where one month's money went, in charts. `?month=`. */
export function AnalyticsPage() {
  const { month, today, state, setMonth } = useExpensesMonth();
  useReloadOnNewDay(today);
  return (
    <div className="flex flex-col gap-5">
      <ExpensesHeader title="Analytics" month={month} today={today} setMonth={setMonth} />
      <div className="flex flex-col gap-2.5">
        <AnalyticsTab month={month} state={state} />
      </div>
    </div>
  );
}
