// Day, ISO week, month and year periods, named by a key: '2026-12-11', '2026-W50', '2026-12', '2026'.
// Weeks follow ISO 8601: they start on Monday and belong to the year of their Thursday. All arithmetic goes
// through the UTC date helpers in dates.ts.
import { addDays, inYears, isoWeekday, lastDayOfMonth } from './dates';

export type PeriodKind = 'day' | 'week' | 'month' | 'year';

export const PERIOD_KINDS: readonly PeriodKind[] = ['day', 'week', 'month', 'year'];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const WEEK = /^(\d{4})-W(\d{2})$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const YEAR = /^\d{4}$/;

function isDate(date: string): boolean {
  if (!DAY.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  // A day like 2026-12-32 is an Invalid Date, whose toISOString throws.
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

/** The ISO year and week number of a date, taken from the Thursday of its week. */
function isoWeekOf(date: string): { year: number; week: number } {
  const thursday = addDays(date, 4 - isoWeekday(date));
  const year = Number(thursday.slice(0, 4));
  const daysIntoYear = (Date.parse(`${thursday}T00:00:00Z`) - Date.parse(`${year}-01-01T00:00:00Z`)) / 86_400_000;
  return { year, week: Math.floor(daysIntoYear / 7) + 1 };
}

function weekKey(year: number, week: number): string {
  return `${String(year).padStart(4, '0')}-W${String(week).padStart(2, '0')}`;
}

export function periodKey(kind: PeriodKind, date: string): string {
  if (!isDate(date)) throw new RangeError(`Not a date: ${date}`);
  switch (kind) {
    case 'day':
      return date;
    case 'week': {
      const { year, week } = isoWeekOf(date);
      return weekKey(year, week);
    }
    case 'month':
      return date.slice(0, 7);
    case 'year':
      return date.slice(0, 4);
  }
}

/** Whether `key` names a real period in a year the app takes. */
export function isPeriodKey(kind: PeriodKind, key: string): boolean {
  return wellFormed(kind, key) && inYears(key);
}

/** A real period in any year: a step back or forward may leave the years the app takes. */
function wellFormed(kind: PeriodKind, key: string): boolean {
  switch (kind) {
    case 'day':
      return isDate(key);
    case 'week': {
      const match = WEEK.exec(key);
      if (!match) return false;
      const week = Number(match[2]);
      // December 28th always falls in the last week of its ISO year.
      return week >= 1 && week <= isoWeekOf(`${match[1]}-12-28`).week;
    }
    case 'month':
      return MONTH.test(key);
    case 'year':
      return YEAR.test(key);
  }
}

export function assertKey(kind: PeriodKind, key: string): void {
  if (!wellFormed(kind, key)) throw new RangeError(`Not a ${kind} key: ${key}`);
}

/** The first day of the period, inclusive. */
export function periodStart(kind: PeriodKind, key: string): string {
  assertKey(kind, key);
  switch (kind) {
    case 'day':
      return key;
    case 'week': {
      const [year, week] = key.split('-W').map(Number);
      // January 4th is always in week 1.
      const january4 = `${String(year).padStart(4, '0')}-01-04`;
      return addDays(january4, 1 - isoWeekday(january4) + (week - 1) * 7);
    }
    case 'month':
      return `${key}-01`;
    case 'year':
      return `${key}-01-01`;
  }
}

/** The last day of the period, inclusive. */
export function periodEnd(kind: PeriodKind, key: string): string {
  assertKey(kind, key);
  switch (kind) {
    case 'day':
      return key;
    case 'week':
      return addDays(periodStart('week', key), 6);
    case 'month':
      return `${key}-${lastDayOfMonth(key)}`;
    case 'year':
      return `${key}-12-31`;
  }
}

export function nextPeriod(kind: PeriodKind, key: string): string {
  return periodKey(kind, addDays(periodEnd(kind, key), 1));
}

export function previousPeriod(kind: PeriodKind, key: string): string {
  return periodKey(kind, addDays(periodStart(kind, key), -1));
}
