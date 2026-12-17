import { describe, expect, it } from 'vitest';
import { spendingPace } from '../src/modules/expenses/public';

const zeros = (n: number) => Array.from({ length: n }, () => 0);

describe('spendingPace', () => {
  it('runs the totals day by day, up to today for this month and through every day of last month', () => {
    const pace = spendingPace(
      [
        { date: '2026-11-02', minor: 1000 },
        { date: '2026-11-02', minor: 500 },
        { date: '2026-11-30', minor: 250 },
        { date: '2026-12-01', minor: 4000 },
        { date: '2026-12-03', minor: 300 },
        { date: '2026-12-03', minor: 200 },
      ],
      '2026-12-04',
    );

    expect(pace.month).toBe('2026-12');
    expect(pace.thisMonth).toEqual([4000, 4000, 4500, 4500]);
    expect(pace.lastMonth).toEqual([0, 1500, ...Array.from({ length: 27 }, () => 1500), 1750]);
    expect(pace.lastMonth).toHaveLength(30);
    expect(pace.spentMinor).toBe(4500);
  });

  it('projects the spending so far over the whole month, rounding half away from zero', () => {
    // 128400 by Dec 11 of 31 days: 361854.5454…
    const points = [{ date: '2026-12-05', minor: 128400 }];
    expect(spendingPace(points, '2026-12-11').projectedMinor).toBe(361855);
    // 1 over 2 days of a 31-day month is 15.5, which rounds up.
    expect(spendingPace([{ date: '2026-12-01', minor: 1 }], '2026-12-02').projectedMinor).toBe(16);
    // Spent so far already covers the last day.
    expect(spendingPace(points, '2026-12-31').projectedMinor).toBe(128400);
  });

  it('measures Dec 31 against a 30-day November', () => {
    const pace = spendingPace(
      [
        { date: '2026-11-30', minor: 700 },
        { date: '2026-12-31', minor: 900 },
      ],
      '2026-12-31',
    );

    expect(pace.thisMonth).toHaveLength(31);
    expect(pace.lastMonth).toHaveLength(30);
    expect(pace.lastMonth[29]).toBe(700);
    expect([pace.spentMinor, pace.projectedMinor]).toEqual([900, 900]);
  });

  it('ignores anything outside the two months and anything dated after today', () => {
    const pace = spendingPace(
      [
        { date: '2026-10-31', minor: 111 },
        { date: '2026-12-09', minor: 222 },
        { date: '2027-01-01', minor: 333 },
        { date: '2026-12-08', minor: 5 },
      ],
      '2026-12-08',
    );

    expect(pace.lastMonth).toEqual(zeros(30));
    expect(pace.thisMonth).toEqual([...zeros(7), 5]);
    expect(pace.spentMinor).toBe(5);
  });

  it('gives zeros for a month with no expenses', () => {
    expect(spendingPace([], '2027-03-02')).toEqual({
      month: '2027-03',
      spentMinor: 0,
      projectedMinor: 0,
      thisMonth: [0, 0],
      lastMonth: zeros(28),
    });
  });

  it('knows a leap February as last month', () => {
    expect(spendingPace([], '2028-03-01').lastMonth).toHaveLength(29);
  });
});
