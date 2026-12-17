import { describe, expect, it } from 'vitest';
import { addDays, isoWeekday } from '../src/dates';
import {
  isPeriodKey,
  nextPeriod,
  PERIOD_KINDS,
  periodEnd,
  periodKey,
  periodStart,
  previousPeriod,
} from '../src/periods';

describe('periodKey', () => {
  it('names the day, week, month and year of a date', () => {
    expect(periodKey('day', '2026-12-11')).toBe('2026-12-11');
    expect(periodKey('week', '2026-12-11')).toBe('2026-W50');
    expect(periodKey('month', '2026-12-11')).toBe('2026-12');
    expect(periodKey('year', '2026-12-11')).toBe('2026');
    expect(periodKey('week', '2026-12-28')).toBe('2026-W53');
    expect(periodKey('week', '2027-01-01')).toBe('2026-W53');
    expect(periodKey('week', '2027-01-04')).toBe('2027-W01');
    expect(periodKey('week', '2024-12-30')).toBe('2025-W01');
  });

  it('throws a RangeError for an impossible date', () => {
    expect(() => periodKey('day', '2026-02-30')).toThrow(new RangeError('Not a date: 2026-02-30'));
    expect(() => periodKey('week', 'tomorrow')).toThrow(new RangeError('Not a date: tomorrow'));
  });
});

describe('periodStart and periodEnd', () => {
  it('gives each period’s first and last day', () => {
    expect([periodStart('week', '2026-W50'), periodEnd('week', '2026-W50')]).toEqual(['2026-12-07', '2026-12-13']);
    expect([periodStart('week', '2026-W53'), periodEnd('week', '2026-W53')]).toEqual(['2026-12-28', '2027-01-03']);
    expect([periodStart('week', '2025-W01'), periodEnd('week', '2025-W01')]).toEqual(['2024-12-30', '2025-01-05']);
    expect([periodStart('month', '2028-02'), periodEnd('month', '2028-02')]).toEqual(['2028-02-01', '2028-02-29']);
    expect(periodEnd('month', '2026-02')).toBe('2026-02-28');
    expect([periodStart('year', '2026'), periodEnd('year', '2026')]).toEqual(['2026-01-01', '2026-12-31']);
    expect([periodStart('day', '2026-12-11'), periodEnd('day', '2026-12-11')]).toEqual(['2026-12-11', '2026-12-11']);
  });

  it('throws a RangeError for a key that is not one', () => {
    expect(() => periodStart('week', '2025-W53')).toThrow(new RangeError('Not a week key: 2025-W53'));
    expect(() => periodEnd('month', '2026-13')).toThrow(new RangeError('Not a month key: 2026-13'));
  });
});

describe('nextPeriod and previousPeriod', () => {
  it('steps to the next and the previous period', () => {
    expect(nextPeriod('week', '2026-W53')).toBe('2027-W01');
    expect(previousPeriod('week', '2027-W01')).toBe('2026-W53');
    expect(nextPeriod('week', '2025-W52')).toBe('2026-W01');
    expect(previousPeriod('week', '2026-W01')).toBe('2025-W52');
    expect(nextPeriod('month', '2026-12')).toBe('2027-01');
    expect(previousPeriod('month', '2027-01')).toBe('2026-12');
    expect(nextPeriod('day', '2026-12-31')).toBe('2027-01-01');
    expect(previousPeriod('day', '2028-03-01')).toBe('2028-02-29');
    expect(nextPeriod('year', '2026')).toBe('2027');
    expect(previousPeriod('year', '2026')).toBe('2025');
  });

  it('throws a RangeError for a key that is not one', () => {
    expect(() => nextPeriod('year', '26')).toThrow(new RangeError('Not a year key: 26'));
    expect(() => previousPeriod('day', '2026-02-29')).toThrow(new RangeError('Not a day key: 2026-02-29'));
  });
});

describe('isPeriodKey', () => {
  it.each([
    ['day', '2028-02-29'],
    ['week', '2026-W53'],
    ['month', '2026-12'],
    ['year', '2026'],
  ] as const)('accepts the %s key %s', (kind, key) => {
    expect(isPeriodKey(kind, key)).toBe(true);
  });

  it.each([
    ['day', '2026-02-29'],
    ['day', '2026-12-1'],
    ['day', '2026-12-32'],
    ['day', '2026-13-01'],
    ['week', '2025-W53'],
    ['week', '2026-W00'],
    ['week', '2026-W54'],
    ['week', '2026-W5'],
    ['month', '2026-13'],
    ['month', '2026-00'],
    ['year', '26'],
    ['year', '20261'],
  ] as const)('refuses the %s key %s', (kind, key) => {
    expect(isPeriodKey(kind, key)).toBe(false);
  });
});

describe('every day of 2020–2030', () => {
  it('sits inside its week, which starts on a Monday, and round-trips next and previous', () => {
    for (let date = '2020-01-01'; date <= '2030-12-31'; date = addDays(date, 1)) {
      const weekStart = periodStart('week', periodKey('week', date));
      const weekEnd = periodEnd('week', periodKey('week', date));
      expect(isoWeekday(weekStart)).toBe(1);
      expect(weekStart <= date && date <= weekEnd).toBe(true);
      expect(addDays(weekStart, 6)).toBe(weekEnd);

      for (const kind of PERIOD_KINDS) {
        const key = periodKey(kind, date);
        expect(isPeriodKey(kind, key)).toBe(true);
        expect(periodStart(kind, key) <= date && date <= periodEnd(kind, key)).toBe(true);
        expect(previousPeriod(kind, nextPeriod(kind, key))).toBe(key);
        expect(nextPeriod(kind, previousPeriod(kind, key))).toBe(key);
        expect(addDays(periodEnd(kind, key), 1)).toBe(periodStart(kind, nextPeriod(kind, key)));
      }
    }
  });
});
