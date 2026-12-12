import { describe, expect, it } from 'vitest';
import { addGoalHeading, formatGoalNumber, formatGoalProgress, formatPeriod, relativePeriod } from './format';

describe('formatGoalNumber', () => {
  it.each([
    ['2500.00', '2,500'],
    ['1240.50', '1,240.50'],
    ['0.00', '0'],
    ['0.05', '0.05'],
    ['999999999.99', '999,999,999.99'],
  ])('writes %s as %s', (value, written) => {
    expect(formatGoalNumber(value)).toBe(written);
  });
});

describe('formatGoalProgress', () => {
  it.each([
    [{ current: '1240.50', target: '2500.00', unit: '$' }, '$1,240.50 of $2,500'],
    [{ current: '1.00', target: '4.00', unit: 'books' }, '1 of 4 books'],
    [{ current: '500.00', target: '1000.00', unit: '₼' }, '500 of 1,000 ₼'],
    [{ current: '0.00', target: '10.00', unit: '' }, '0 of 10'],
  ])('writes %j as %s', (goal, written) => {
    expect(formatGoalProgress(goal)).toBe(written);
  });
});

describe('formatPeriod', () => {
  it.each([
    ['week', '2026-W50', 'Dec 7 – 13, 2026'],
    ['week', '2026-W49', 'Nov 30 – Dec 6, 2026'],
    ['week', '2026-W53', 'Dec 28, 2026 – Jan 3, 2027'],
    ['week', '2026-W01', 'Dec 29, 2025 – Jan 4, 2026'],
    ['month', '2026-12', 'December 2026'],
    ['year', '2026', '2026'],
  ] as const)('writes the %s %s as %s', (kind, key, written) => {
    expect(formatPeriod(kind, key)).toBe(written);
  });
});

describe('relativePeriod', () => {
  it.each([
    ['week', '2026-W50', 'This week'],
    ['week', '2026-W49', 'Last week'],
    ['week', '2026-W51', 'Next week'],
    ['month', '2026-12', 'This month'],
    ['month', '2026-11', 'Last month'],
    ['month', '2027-01', 'Next month'],
    ['year', '2026', 'This year'],
    ['year', '2025', 'Last year'],
    ['year', '2027', 'Next year'],
  ] as const)('calls the %s %s “%s” on Dec 8, 2026', (kind, key, word) => {
    expect(relativePeriod(kind, key, '2026-12-08')).toBe(word);
  });

  it('says nothing about a period further away', () => {
    expect(relativePeriod('week', '2026-W48', '2026-12-08')).toBeNull();
    expect(relativePeriod('month', '2026-10', '2026-12-08')).toBeNull();
  });

  it('counts New Year’s Day 2027 as week 53 of 2026', () => {
    expect(relativePeriod('week', '2026-W53', '2027-01-01')).toBe('This week');
    expect(relativePeriod('week', '2027-W01', '2027-01-01')).toBe('Next week');
  });
});

describe('addGoalHeading', () => {
  it.each([
    ['week', '2026-W50', 'Add goal for this week'],
    ['week', '2026-W49', 'Add goal for last week'],
    ['week', '2026-W51', 'Add goal for next week'],
    ['month', '2026-12', 'Add goal for this month'],
    ['year', '2027', 'Add goal for next year'],
  ] as const)('names the %s %s as “%s” on Dec 8, 2026', (kind, key, heading) => {
    expect(addGoalHeading(kind, key, '2026-12-08')).toBe(heading);
  });

  it.each([
    ['week', '2026-W48', 'Add goal for Nov 23 – 29, 2026'],
    ['month', '2027-03', 'Add goal for March 2027'],
    ['year', '2030', 'Add goal for 2030'],
  ] as const)('names the further %s %s by its dates: “%s”', (kind, key, heading) => {
    expect(addGoalHeading(kind, key, '2026-12-08')).toBe(heading);
  });
});
