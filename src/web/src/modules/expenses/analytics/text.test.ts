import { describe, expect, it } from 'vitest';
import { comparisonLabel, costliestSentence, keptSentence, mostExpensiveSentence, nothingSpent } from './text';

describe('comparisonLabel', () => {
  it('says how much less than last month by the same day', () => {
    expect(comparisonLabel(88000, 100000, '2026-11-11')).toBe('12% less than by Nov 11');
  });

  it('says how much more', () => {
    expect(comparisonLabel(108000, 100000, '2026-11-11')).toBe('8% more than by Nov 11');
  });

  it('says the same when the difference rounds to no percent', () => {
    expect(comparisonLabel(100000, 100000, '2026-11-11')).toBe('The same as by Nov 11');
    expect(comparisonLabel(100100, 100000, '2026-11-11')).toBe('The same as by Nov 11');
  });

  it('says nothing when last month had spent nothing by then', () => {
    expect(comparisonLabel(88000, 0, '2026-11-11')).toBeNull();
  });
});

describe('mostExpensiveSentence', () => {
  const months = (...spent: number[]) =>
    spent.map((spentMinor, i) => ({ month: `2026-${String(7 + i).padStart(2, '0')}`, spentMinor }));

  it('names the month with the most spending', () => {
    expect(mostExpensiveSentence(months(100, 200, 900, 400, 500, 300))).toBe(
      'September was your most expensive month of these six.',
    );
  });

  it('gives a tie to the later month', () => {
    expect(mostExpensiveSentence(months(900, 200, 100, 400, 900, 300))).toBe(
      'November was your most expensive month of these six.',
    );
  });

  it('says nothing when every month is 0', () => {
    expect(mostExpensiveSentence(months(0, 0, 0, 0, 0, 0))).toBeNull();
    expect(mostExpensiveSentence([])).toBeNull();
  });
});

describe('nothingSpent', () => {
  it('says so in the present for the current month', () => {
    expect(nothingSpent('2026-12', 'current')).toBe('Nothing spent in December yet.');
  });

  it('says so in the past for a past month', () => {
    expect(nothingSpent('2026-11', 'past')).toBe('Nothing was spent in November.');
  });
});

describe('costliestSentence', () => {
  it('names the weekday in the plural with its average', () => {
    expect(costliestSentence({ weekday: 5, averageMinor: 18700 }, 'USD')).toBe(
      'Fridays cost you the most, about $187.00 each.',
    );
    expect(costliestSentence({ weekday: 1, averageMinor: 4250 }, 'AZN')).toBe(
      'Mondays cost you the most, about 42.50 ₼ each.',
    );
  });

  it('names every weekday', () => {
    const names = ([1, 2, 3, 4, 5, 6, 7] as const).map(
      (weekday) => costliestSentence({ weekday, averageMinor: 100 }, 'USD')!.split(' ')[0],
    );

    expect(names).toEqual(['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays']);
  });

  it('says nothing without a costliest day', () => {
    expect(costliestSentence(null, 'USD')).toBeNull();
  });
});

describe('keptSentence', () => {
  const month = (name: string, incomeMinor: number, spentMinor: number) => ({
    month: `2026-${name}`,
    incomeMinor,
    spentMinor,
  });

  it('says what share of the last month’s income was kept, and that it is down on the first earlier month', () => {
    expect(
      keptSentence([month('09', 100000, 56000), month('10', 100000, 50000), month('11', 100000, 68000)], 'past'),
    ).toBe('You kept 32% of November’s income, down from 44% in September.');
  });

  it('says up from', () => {
    expect(
      keptSentence([month('09', 100000, 80000), month('10', 100000, 50000), month('11', 100000, 68000)], 'past'),
    ).toBe('You kept 32% of November’s income, up from 20% in September.');
  });

  it('says up from a negative share when the earlier month spent more than it earned', () => {
    expect(
      keptSentence([month('09', 100000, 105000), month('10', 100000, 50000), month('11', 100000, 68000)], 'past'),
    ).toBe('You kept 32% of November’s income, up from -5% in September.');
  });

  it('says the same as when the shares are equal', () => {
    expect(
      keptSentence([month('09', 100000, 68000), month('10', 100000, 50000), month('11', 200000, 136000)], 'past'),
    ).toBe('You kept 32% of November’s income, the same as in September.');
  });

  it('compares with the first earlier month that has income, skipping one without', () => {
    expect(keptSentence([month('09', 0, 90000), month('10', 100000, 50000), month('11', 100000, 68000)], 'past')).toBe(
      'You kept 32% of November’s income, down from 50% in October.',
    );
  });

  it('has nothing to compare with when no earlier month has income', () => {
    expect(keptSentence([month('09', 0, 0), month('10', 0, 5000), month('11', 100000, 68000)], 'past')).toBe(
      'You kept 32% of November’s income.',
    );
    expect(keptSentence([month('11', 100000, 68000)], 'past')).toBe('You kept 32% of November’s income.');
  });

  it('rounds half up', () => {
    expect(keptSentence([month('11', 200000, 135000)], 'past')).toBe('You kept 33% of November’s income.');
  });

  it('says how much more was spent than earned below zero', () => {
    expect(keptSentence([month('09', 100000, 56000), month('11', 100000, 112000)], 'past')).toBe(
      'You spent 12% more than November’s income.',
    );
  });

  it('says no income was recorded when the last month has none', () => {
    expect(keptSentence([month('09', 100000, 56000), month('11', 0, 30000)], 'past')).toBe(
      'No income recorded in November.',
    );
  });

  it('says so far for the current month, with no comparison to a whole one', () => {
    const before = month('11', 100000, 50000);
    expect(keptSentence([before, month('12', 100000, 68000)], 'current')).toBe(
      'So far you’ve kept 32% of December’s income.',
    );
    expect(keptSentence([before, month('12', 100000, 112000)], 'current')).toBe(
      'So far you’ve spent 12% more than December’s income.',
    );
    expect(keptSentence([before, month('12', 0, 30000)], 'current')).toBe('No income recorded in December yet.');
  });

  it('says nothing when every month is 0, or there are none', () => {
    expect(keptSentence([month('09', 0, 0), month('10', 0, 0), month('11', 0, 0)], 'past')).toBeNull();
    expect(keptSentence([], 'past')).toBeNull();
  });
});
