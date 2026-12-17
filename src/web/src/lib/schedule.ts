import { addDays, type ListSchedule } from '@magnetary/shared';
import { formatDay, formatWeekday } from './format';
import { tr } from './i18n';
import { messages } from './messages';

/** Any Monday: weekday number 1 to 7 counts from it, so `formatWeekday` names the day in the language in effect. */
const A_MONDAY = '2026-12-07';

/** 'Mon' for 1 … 'Sun' for 7 ('B.e.' … 'B.'). */
export function weekdayShort(day: number): string {
  return formatWeekday(addDays(A_MONDAY, day - 1));
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 'No repeat', 'Every day', 'Weekdays', 'Weekends', 'Mon, Wed, Fri', 'Monthly on the 31st' or 'Yearly on Mar 15'. */
export function scheduleLabel(schedule: ListSchedule): string {
  const t = tr(messages);
  switch (schedule.kind) {
    case 'none':
      return t.noRepeat;
    case 'daily':
      return t.everyDay;
    case 'weekdays':
      return t.weekdays;
    case 'weekends':
      return t.weekends;
    case 'days':
      return schedule.days.map(weekdayShort).join(', ');
    case 'monthly':
      return t.monthlyOn(schedule.day);
    case 'yearly':
      // 2000 is a leap year, so Feb 29 is a day too.
      return t.yearlyOn(formatDay(`2000-${pad(schedule.month)}-${pad(schedule.day)}`));
  }
}

/** 'Starts tomorrow' or 'Starts Dec 14' for something switched on that has not started yet, else null. */
export function startsLabel(activeFrom: string | null, today: string): string | null {
  if (activeFrom === null || activeFrom <= today) return null;
  const t = tr(messages);
  return activeFrom === addDays(today, 1) ? t.startsTomorrow : t.startsOn(formatDay(activeFrom));
}

/** A toast that adds when the thing starts, if that is ahead: 'Bill restored. Starts Jan 1.' or 'Bill restored'. */
export function withStart(done: string, activeFrom: string | null, today: string): string {
  const starts = startsLabel(activeFrom, today);
  return starts === null ? done : tr(messages).doneStarting(done, starts);
}
