import { describe, expect, it } from 'vitest';
import { addDays } from '../src/dates';
import {
  activeFromOnCreate,
  activeFromOnSwitchOn,
  DaySchedule,
  isActiveIn,
  ListSchedule,
  occurrenceIn,
  periodState,
  sameMonthSchedule,
  scheduleKind,
} from '../src/schedules';

const week = Array.from({ length: 7 }, (_, i) => addDays('2026-12-07', i));

describe('occurrenceIn', () => {
  it('matches day schedules over the week of Dec 7, 2026', () => {
    const matches = (schedule: DaySchedule) => week.filter((day) => occurrenceIn(schedule, day) === day);
    expect(matches({ kind: 'none' })).toEqual([]);
    expect(matches({ kind: 'daily' })).toEqual(week);
    expect(matches({ kind: 'weekdays' })).toEqual(week.slice(0, 5));
    expect(matches({ kind: 'weekends' })).toEqual(['2026-12-12', '2026-12-13']);
    expect(matches({ kind: 'days', days: [1, 3, 5] })).toEqual(['2026-12-07', '2026-12-09', '2026-12-11']);
    expect(occurrenceIn({ kind: 'weekends' }, '2026-12-11')).toBeNull();
  });

  it('puts day 31 on the last day of a short month', () => {
    const monthly31 = { kind: 'monthly', day: 31 } as const;
    expect(occurrenceIn(monthly31, '2026-02')).toBe('2026-02-28');
    expect(occurrenceIn(monthly31, '2028-02')).toBe('2028-02-29');
    expect(occurrenceIn(monthly31, '2026-04')).toBe('2026-04-30');
    expect(occurrenceIn(monthly31, '2026-12')).toBe('2026-12-31');
    expect(occurrenceIn({ kind: 'monthly', day: 1 }, '2027-01')).toBe('2027-01-01');
  });

  it('clamps monthly days 29, 30 and 31 to the month end, leap and century years included', () => {
    const table: [string, string, string, string][] = [
      ['2026-02', '2026-02-28', '2026-02-28', '2026-02-28'],
      ['2028-02', '2028-02-29', '2028-02-29', '2028-02-29'],
      ['2026-04', '2026-04-29', '2026-04-30', '2026-04-30'],
      ['1900-02', '1900-02-28', '1900-02-28', '1900-02-28'],
      ['2100-02', '2100-02-28', '2100-02-28', '2100-02-28'],
    ];
    for (const [month, ...expected] of table) {
      const actual = ([29, 30, 31] as const).map((day) => occurrenceIn({ kind: 'monthly', day }, month));
      expect(actual, month).toEqual(expected);
    }
  });

  it('puts a yearly Feb 30 on the last day of February', () => {
    const feb30 = { kind: 'yearly', month: 2, day: 30 } as const;
    expect(occurrenceIn(feb30, '2027-02')).toBe('2027-02-28');
    expect(occurrenceIn(feb30, '2028-02')).toBe('2028-02-29');
  });

  it('falls on Feb 29 only in leap years, and only in its month', () => {
    const feb29 = { kind: 'yearly', month: 2, day: 29 } as const;
    expect(occurrenceIn(feb29, '2027-02')).toBe('2027-02-28');
    expect(occurrenceIn(feb29, '2028-02')).toBe('2028-02-29');
    expect(occurrenceIn(feb29, '2027-03')).toBeNull();
    expect(occurrenceIn({ kind: 'yearly', month: 12, day: 15 }, '2026-12')).toBe('2026-12-15');
  });

  it('throws for a period of the wrong kind', () => {
    expect(() => occurrenceIn({ kind: 'daily' }, '2026-12')).toThrow(RangeError);
    expect(() => occurrenceIn({ kind: 'monthly', day: 1 }, '2026-12-11')).toThrow(RangeError);
  });
});

describe('scheduleKind', () => {
  it('fills days for day schedules and months for monthly and yearly ones', () => {
    expect(scheduleKind({ kind: 'weekdays' })).toBe('day');
    expect(scheduleKind({ kind: 'days', days: [2] })).toBe('day');
    expect(scheduleKind({ kind: 'monthly', day: 5 })).toBe('month');
    expect(scheduleKind({ kind: 'yearly', month: 1, day: 5 })).toBe('month');
  });
});

describe('start rules', () => {
  it('starts what is created today in the current period', () => {
    expect(activeFromOnCreate('day', '2026-12-11')).toBe('2026-12-11');
    expect(activeFromOnCreate('month', '2026-12-11')).toBe('2026-12-01');
  });

  it('starts what is switched on today from tomorrow, or the first period after it', () => {
    expect(activeFromOnSwitchOn('day', '2026-12-11')).toBe('2026-12-12');
    expect(activeFromOnSwitchOn('day', '2026-12-31')).toBe('2027-01-01');
    expect(activeFromOnSwitchOn('month', '2026-12-11')).toBe('2027-01-01');
    expect(activeFromOnSwitchOn('month', '2026-11-30')).toBe('2026-12-01');
    expect(activeFromOnSwitchOn('month', '2026-12-31')).toBe('2027-01-01');
    expect(activeFromOnSwitchOn('week', '2026-12-11')).toBe('2026-12-14');
    expect(activeFromOnSwitchOn('week', '2026-12-13')).toBe('2026-12-14');
    expect(activeFromOnSwitchOn('year', '2026-12-31')).toBe('2027-01-01');
    expect(activeFromOnSwitchOn('day', '2028-02-28')).toBe('2028-02-29');
    expect(activeFromOnSwitchOn('week', '2028-02-28')).toBe('2028-03-06');
    expect(activeFromOnSwitchOn('month', '2028-02-28')).toBe('2028-03-01');
    expect(activeFromOnSwitchOn('week', '2026-12-31')).toBe('2027-01-04');
    expect(activeFromOnSwitchOn('month', '2027-12-31')).toBe('2028-01-01');
    expect(activeFromOnSwitchOn('year', '2027-12-31')).toBe('2028-01-01');
  });

  it('is active only once switched on and started', () => {
    expect(isActiveIn(null, 'day', '2026-12-11')).toBe(false);
    expect(isActiveIn('2026-12-12', 'day', '2026-12-11')).toBe(false);
    expect(isActiveIn('2026-12-12', 'day', '2026-12-12')).toBe(true);
    expect(isActiveIn('2027-01-01', 'month', '2026-12')).toBe(false);
    expect(isActiveIn('2027-01-01', 'month', '2027-01')).toBe(true);
    expect(isActiveIn('2026-12-01', 'month', '2026-12')).toBe(true);
  });
});

describe('periodState', () => {
  it('tells past, current and future periods apart', () => {
    expect(periodState('day', '2026-12-10', '2026-12-11')).toBe('past');
    expect(periodState('day', '2026-12-11', '2026-12-11')).toBe('current');
    expect(periodState('day', '2026-12-12', '2026-12-11')).toBe('future');
    expect(periodState('month', '2026-12', '2026-12-31')).toBe('current');
    expect(periodState('month', '2027-01', '2026-12-31')).toBe('future');
    expect(periodState('month', '2026-11', '2026-12-01')).toBe('past');
  });

  it('throws for a key of the wrong kind', () => {
    expect(() => periodState('day', '2026-12', '2026-12-11')).toThrow(RangeError);
    expect(() => periodState('month', '2026-12-11', '2026-12-11')).toThrow(RangeError);
  });
});

describe('ListSchedule', () => {
  it('validates schedules', () => {
    expect(ListSchedule.safeParse({ kind: 'days', days: [1, 3, 5] }).success).toBe(true);
    expect(ListSchedule.safeParse({ kind: 'yearly', month: 2, day: 30 }).success).toBe(true);
    expect(ListSchedule.safeParse({ kind: 'daily' }).success).toBe(true);

    const empty = ListSchedule.safeParse({ kind: 'days', days: [] });
    expect(empty.success ? [] : empty.error.issues.map((issue) => issue.message)).toEqual(['Pick at least one day.']);
    for (const days of [
      [5, 1],
      [1, 1],
    ]) {
      const result = ListSchedule.safeParse({ kind: 'days', days });
      expect(result.success ? [] : result.error.issues.map((issue) => issue.message)).toEqual([
        'List each day once, Monday first.',
      ]);
    }

    for (const bad of [
      { kind: 'days', days: [0] },
      { kind: 'days', days: [8] },
      { kind: 'daily', days: [1] },
      { kind: 'monthly', day: 32 },
      { kind: 'monthly', day: 0 },
      { kind: 'yearly', month: 13, day: 1 },
      { kind: 'yearly', day: 1 },
    ]) {
      expect(ListSchedule.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('names the missing field instead of reporting an opaque union error', () => {
    const missingDays = ListSchedule.safeParse({ kind: 'days' });
    expect(missingDays.success ? [] : missingDays.error.issues.map((issue) => issue.path)).toEqual([['days']]);
    const missingDay = ListSchedule.safeParse({ kind: 'monthly' });
    expect(missingDay.success ? [] : missingDay.error.issues.map((issue) => issue.path)).toEqual([['day']]);
    const unknown = ListSchedule.safeParse({ kind: 'hourly' });
    expect(unknown.success ? [] : unknown.error.issues.map((issue) => issue.code)).toEqual(['invalid_union']);
    const unknownPath = unknown.success ? [] : unknown.error.issues.map((issue) => issue.path);
    expect(unknownPath).toEqual([['kind']]);
  });
});

describe('sameMonthSchedule', () => {
  it('compares kind, day and, for a yearly one, month', () => {
    expect(sameMonthSchedule({ kind: 'monthly', day: 5 }, { kind: 'monthly', day: 5 })).toBe(true);
    expect(sameMonthSchedule({ kind: 'monthly', day: 5 }, { kind: 'monthly', day: 6 })).toBe(false);
    expect(sameMonthSchedule({ kind: 'yearly', month: 3, day: 5 }, { kind: 'yearly', month: 3, day: 5 })).toBe(true);
    expect(sameMonthSchedule({ kind: 'yearly', month: 3, day: 5 }, { kind: 'yearly', month: 4, day: 5 })).toBe(false);
    expect(sameMonthSchedule({ kind: 'monthly', day: 5 }, { kind: 'yearly', month: 3, day: 5 })).toBe(false);
    expect(sameMonthSchedule({ kind: 'yearly', month: 3, day: 5 }, { kind: 'monthly', day: 5 })).toBe(false);
  });
});
