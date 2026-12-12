import { describe, expect, it } from 'vitest';
import { comparisonLabel, mostExpensiveSentence, nothingSpent } from './text';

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
