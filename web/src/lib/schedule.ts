import { addDays, type ListSchedule } from '@magnetary/shared';
import { formatDay } from './format';

/** Monday first, so a weekday number (1 to 7) minus one is its index. */
export const WEEKDAY_SHORT: readonly string[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 1st, 2nd, 3rd, 4th, 11th, 21st. */
export function ordinal(n: number): string {
  const teens = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teens ? 'th' : (({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th');
  return `${n}${suffix}`;
}

/** 'No repeat', 'Every day', 'Weekdays', 'Weekends', 'Mon, Wed, Fri', 'Monthly on the 31st' or 'Yearly on Mar 15'. */
export function scheduleLabel(schedule: ListSchedule): string {
  switch (schedule.kind) {
    case 'none':
      return 'No repeat';
    case 'daily':
      return 'Every day';
    case 'weekdays':
      return 'Weekdays';
    case 'weekends':
      return 'Weekends';
    case 'days':
      return schedule.days.map((day) => WEEKDAY_SHORT[day - 1]).join(', ');
    case 'monthly':
      return `Monthly on the ${ordinal(schedule.day)}`;
    case 'yearly':
      return `Yearly on ${MONTH_SHORT[schedule.month - 1]} ${schedule.day}`;
  }
}

/** 'Starts tomorrow' or 'Starts Dec 14' for something switched on that has not started yet, else null. */
export function startsLabel(activeFrom: string | null, today: string): string | null {
  if (activeFrom === null || activeFrom <= today) return null;
  return activeFrom === addDays(today, 1) ? 'Starts tomorrow' : `Starts ${formatDay(activeFrom)}`;
}

/** A toast that adds when the thing starts, if that is ahead: 'Bill restored. Starts Jan 1.' or 'Bill restored'. */
export function withStart(done: string, activeFrom: string | null, today: string): string {
  const starts = startsLabel(activeFrom, today);
  return starts === null ? done : `${done}. ${starts}.`;
}
