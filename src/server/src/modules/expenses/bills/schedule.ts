import type { MonthSchedule } from '@magnetary/shared';
import type { bills } from '../schema';

/** The schedule a bill's three columns stand for. */
export function toMonthSchedule(
  row: Pick<typeof bills.$inferSelect, 'cadence' | 'dueDay' | 'dueMonth'>,
): MonthSchedule {
  if (row.cadence === 'yearly' && row.dueMonth !== null)
    return { kind: 'yearly', month: row.dueMonth, day: row.dueDay };
  return { kind: 'monthly', day: row.dueDay };
}
