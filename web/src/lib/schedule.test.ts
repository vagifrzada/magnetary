import { describe, expect, it } from 'vitest';
import { ordinal, scheduleLabel, startsLabel, WEEKDAY_SHORT } from './schedule';

describe('WEEKDAY_SHORT', () => {
  it('lists the days Monday first, so a weekday number minus one is its index', () => {
    expect(WEEKDAY_SHORT).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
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
