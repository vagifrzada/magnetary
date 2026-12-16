import { describe, expect, it } from 'vitest';
import { setAppLocale } from './i18n';
import { ordinal, ordinalAz } from './messages';
import { scheduleLabel, startsLabel, weekdayShort } from './schedule';

describe('weekdayShort', () => {
  it('names the days Monday first, so weekday number 1 is Monday', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(weekdayShort)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  });
});

describe('in Azerbaijani', () => {
  it('writes a day of the month with the ending its last word takes', () => {
    expect([1, 3, 6, 9, 13, 20, 31].map(ordinalAz)).toEqual([
      '1-ci',
      '3-cü',
      '6-cı',
      '9-cu',
      '13-cü',
      '20-ci',
      '31-ci',
    ]);
  });

  it('labels schedules and starts in Azerbaijani', () => {
    setAppLocale('az');
    expect(scheduleLabel({ kind: 'daily' })).toBe('Hər gün');
    expect(scheduleLabel({ kind: 'monthly', day: 3 })).toBe('Aylıq: ayın 3-cü günü');
    expect(scheduleLabel({ kind: 'yearly', month: 3, day: 15 })).toBe('İllik: 15 mar');
    expect(startsLabel('2026-12-14', '2026-12-08')).toBe('14 dek tarixindən başlayır');
  });
});

describe('ordinal', () => {
  it.each([
    [1, '1st'],
    [2, '2nd'],
    [3, '3rd'],
    [4, '4th'],
    [11, '11th'],
    [12, '12th'],
    [13, '13th'],
    [21, '21st'],
    [22, '22nd'],
    [23, '23rd'],
    [31, '31st'],
  ])('writes %i as %s', (n, written) => {
    expect(ordinal(n)).toBe(written);
  });
});

describe('scheduleLabel', () => {
  it('names the day schedules', () => {
    expect(scheduleLabel({ kind: 'none' })).toBe('No repeat');
    expect(scheduleLabel({ kind: 'daily' })).toBe('Every day');
    expect(scheduleLabel({ kind: 'weekdays' })).toBe('Weekdays');
    expect(scheduleLabel({ kind: 'weekends' })).toBe('Weekends');
    expect(scheduleLabel({ kind: 'days', days: [1, 3, 5] })).toBe('Mon, Wed, Fri');
  });

  it('names the monthly and yearly schedules', () => {
    expect(scheduleLabel({ kind: 'monthly', day: 31 })).toBe('Monthly on the 31st');
    expect(scheduleLabel({ kind: 'yearly', month: 3, day: 15 })).toBe('Yearly on Mar 15');
  });
});

describe('startsLabel', () => {
  it('is null while switched off or already started', () => {
    expect(startsLabel(null, '2026-12-08')).toBeNull();
    expect(startsLabel('2026-12-08', '2026-12-08')).toBeNull();
    expect(startsLabel('2026-12-01', '2026-12-08')).toBeNull();
  });

  it('says tomorrow for the next day and the date for any later one', () => {
    expect(startsLabel('2026-12-09', '2026-12-08')).toBe('Starts tomorrow');
    expect(startsLabel('2026-12-14', '2026-12-08')).toBe('Starts Dec 14');
  });
});
