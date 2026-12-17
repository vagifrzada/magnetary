// When a list (a checklist template, a bill) fills a period, and when a new or switched-on one starts. Day schedules
// fill days; monthly and yearly ones fill months. Dates and period keys are the strings from dates.ts and periods.ts.
import { z } from 'zod';
import { addDays, isoWeekday, lastDayOfMonth } from './dates';
import { isPeriodKey, nextPeriod, type PeriodKind, periodKey, periodStart } from './periods';

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const; // ISO: 1 Monday … 7 Sunday
export type Weekday = (typeof WEEKDAYS)[number];
/** `none` never fills a day on its own: such a template is only poured onto a day by hand. */
export const DAY_SCHEDULE_KINDS = ['none', 'daily', 'weekdays', 'weekends', 'days'] as const;
export const MONTH_SCHEDULE_KINDS = ['monthly', 'yearly'] as const;

const DayOfMonth = z.number().int().min(1).max(31);
const MonthOfYear = z.number().int().min(1).max(12);

const ChosenDays = z
  .array(z.literal(WEEKDAYS))
  .min(1, 'Pick at least one day.')
  .refine((days) => days.every((day, i) => i === 0 || day > days[i - 1]), 'List each day once, Monday first.');

export const DaySchedule = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('none') }),
  z.strictObject({ kind: z.literal('daily') }),
  z.strictObject({ kind: z.literal('weekdays') }),
  z.strictObject({ kind: z.literal('weekends') }),
  z.strictObject({ kind: z.literal('days'), days: ChosenDays }),
]);
export type DaySchedule = z.infer<typeof DaySchedule>;

export const MonthSchedule = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('monthly'), day: DayOfMonth }),
  z.strictObject({ kind: z.literal('yearly'), month: MonthOfYear, day: DayOfMonth }),
]);
export type MonthSchedule = z.infer<typeof MonthSchedule>;

/** Whether two monthly or yearly schedules fall on the same days. */
export const sameMonthSchedule = (a: MonthSchedule, b: MonthSchedule): boolean =>
  a.kind === b.kind && a.day === b.day && (a.kind === 'monthly' || (b.kind === 'yearly' && a.month === b.month));

export const ListSchedule = z.discriminatedUnion('kind', [...DaySchedule.options, ...MonthSchedule.options]);
export type ListSchedule = z.infer<typeof ListSchedule>;

export type PeriodState = 'past' | 'current' | 'future';

/** The kind of list a schedule fills: day schedules fill days, monthly and yearly ones fill months. */
export function scheduleKind(schedule: ListSchedule): 'day' | 'month' {
  return schedule.kind === 'monthly' || schedule.kind === 'yearly' ? 'month' : 'day';
}

function dayInMonth(month: string, day: number): string {
  return `${month}-${String(Math.min(day, lastDayOfMonth(month))).padStart(2, '0')}`;
}

/**
 * The date inside period `key` (of the schedule's kind) that the schedule falls on, or null. A day past the month's end
 * means its last day. Throws RangeError for a key of another kind.
 */
export function occurrenceIn(schedule: ListSchedule, key: string): string | null {
  const kind = scheduleKind(schedule);
  if (!isPeriodKey(kind, key)) throw new RangeError(`Not a ${kind} key: ${key}`);
  switch (schedule.kind) {
    case 'none':
      return null;
    case 'daily':
      return key;
    case 'weekdays':
      return isoWeekday(key) <= 5 ? key : null;
    case 'weekends':
      return isoWeekday(key) >= 6 ? key : null;
    case 'days':
      return (schedule.days as readonly number[]).includes(isoWeekday(key)) ? key : null;
    case 'monthly':
      return dayInMonth(key, schedule.day);
    case 'yearly':
      return Number(key.slice(5)) === schedule.month ? dayInMonth(key, schedule.day) : null;
  }
}

/** `active_from` for something created today: the start of the current period. */
export function activeFromOnCreate(kind: PeriodKind, today: string): string {
  return periodStart(kind, periodKey(kind, today));
}

/** `active_from` for something switched on today: the start of the first period that begins tomorrow or later. */
export function activeFromOnSwitchOn(kind: PeriodKind, today: string): string {
  const tomorrow = addDays(today, 1);
  const key = periodKey(kind, tomorrow);
  return periodStart(kind, periodStart(kind, key) >= tomorrow ? key : nextPeriod(kind, key));
}

/** Switched on (activeFrom not null) and started by the period's first day. */
export function isActiveIn(activeFrom: string | null, kind: PeriodKind, key: string): boolean {
  return activeFrom !== null && activeFrom <= periodStart(kind, key);
}

/** Throws RangeError for a key of another kind. */
export function periodState(kind: PeriodKind, key: string, today: string): PeriodState {
  if (!isPeriodKey(kind, key)) throw new RangeError(`Not a ${kind} key: ${key}`);
  const current = periodKey(kind, today);
  if (key === current) return 'current';
  return key < current ? 'past' : 'future';
}
