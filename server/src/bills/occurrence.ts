import { lastDayOfMonth, type BillCadence } from '@board/shared';

/**
 * The date a bill falls due in `month` (YYYY-MM), or null when it doesn't fall due then (a yearly bill
 * in any month but its own). A due day past the end of the month moves to the month's last day.
 */
export function occurrence(
  bill: { cadence: BillCadence; dueDay: number; dueMonth: number | null },
  month: string,
): string | null {
  if (bill.cadence === 'yearly' && bill.dueMonth !== Number(month.slice(5))) return null;
  const day = Math.min(bill.dueDay, lastDayOfMonth(month));
  return `${month}-${String(day).padStart(2, '0')}`;
}
