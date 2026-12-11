import { describe, expect, it } from 'vitest';
import { addDays, isoWeekday, lastDayOfMonth, monthOf, monthsBack, sameDayLastMonth } from '../src/dates';

describe('monthOf', () => {
  it('takes the YYYY-MM part of a date', () => {
    expect(monthOf('2026-12-08')).toBe('2026-12');
  });
});

describe('addDays', () => {
  it('crosses month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-12-08', 0)).toBe('2026-12-08');
    expect(addDays('2026-12-08', 91)).toBe('2027-03-09');
  });
});

describe('lastDayOfMonth', () => {
  it('knows leap years and short months', () => {
    expect(lastDayOfMonth('2028-02')).toBe(29);
    expect(lastDayOfMonth('2027-02')).toBe(28);
    expect(lastDayOfMonth('2026-11')).toBe(30);
    expect(lastDayOfMonth('2026-12')).toBe(31);
  });
});

describe('monthsBack', () => {
  it('lists months oldest first, ending with the given month', () => {
    expect(monthsBack('2027-02', 3)).toEqual(['2026-12', '2027-01', '2027-02']);
    expect(monthsBack('2026-12', 1)).toEqual(['2026-12']);
  });
});

describe('isoWeekday', () => {
  it('counts Monday as 1 and Sunday as 7', () => {
    expect(isoWeekday('2026-12-07')).toBe(1);
    expect(isoWeekday('2026-12-11')).toBe(5);
    expect(isoWeekday('2026-12-13')).toBe(7);
  });
});

describe('sameDayLastMonth', () => {
  it('is the same day of the previous month', () => {
    expect(sameDayLastMonth('2026-12-11')).toBe('2026-11-11');
    expect(sameDayLastMonth('2026-12-31')).toBe('2026-11-30');
  });

  it('clamps to the last day of a shorter month, leap years included', () => {
    expect(sameDayLastMonth('2026-03-31')).toBe('2026-02-28');
    expect(sameDayLastMonth('2028-03-30')).toBe('2028-02-29');
  });

  it('crosses into the previous year in January', () => {
    expect(sameDayLastMonth('2027-01-31')).toBe('2026-12-31');
    expect(sameDayLastMonth('2027-01-01')).toBe('2026-12-01');
  });
});
