import { isPeriodKey, monthOf, periodState, type PeriodState } from '@magnetary/shared';
import { useSearchParams } from 'react-router';
import { useToday } from '../../lib/useToday';

/**
 * The month both Expenses tabs show, kept in `?month=`. A missing or invalid month means the current Baku month,
 * which is never written to the address.
 */
export function useExpensesMonth(): {
  month: string;
  today: string;
  state: PeriodState;
  setMonth: (next: string) => void;
} {
  const [params, setParams] = useSearchParams();
  const today = useToday().date;
  const asked = params.get('month');
  const month = asked !== null && isPeriodKey('month', asked) ? asked : monthOf(today);

  // Each change is a history entry, so Back returns to the month before. The tab stays as it is.
  function setMonth(next: string) {
    setParams((current) => {
      const query = new URLSearchParams(current);
      if (next === monthOf(today)) query.delete('month');
      else query.set('month', next);
      return query;
    });
  }

  return { month, today, state: periodState('month', month, today), setMonth };
}
