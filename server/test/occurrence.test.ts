import { describe, expect, it } from 'vitest';
import { occurrence } from '../src/modules/expenses/bills/occurrence';

const monthly31 = { cadence: 'monthly', dueDay: 31, dueMonth: null } as const;

describe('occurrence', () => {
  it('keeps the due day when the month is long enough', () => {
    expect(occurrence({ cadence: 'monthly', dueDay: 15, dueMonth: null }, '2026-12')).toBe('2026-12-15');
  });

  it('pads single-digit days', () => {
    expect(occurrence({ cadence: 'monthly', dueDay: 1, dueMonth: null }, '2026-12')).toBe('2026-12-01');
  });

  it('moves a due day of 31 to the last day of a 30-day month', () => {
    expect(occurrence(monthly31, '2026-11')).toBe('2026-11-30');
  });

  it('moves a due day of 31 to Feb 28 in a common year', () => {
    expect(occurrence(monthly31, '2027-02')).toBe('2027-02-28');
  });

  it('moves a due day of 31 to Feb 29 in a leap year', () => {
    expect(occurrence(monthly31, '2028-02')).toBe('2028-02-29');
  });

  it('keeps day 31 in a 31-day month', () => {
    expect(occurrence(monthly31, '2026-12')).toBe('2026-12-31');
  });

  it('moves a yearly Feb 29 bill to Feb 28 in a common year', () => {
    expect(occurrence({ cadence: 'yearly', dueDay: 29, dueMonth: 2 }, '2027-02')).toBe('2027-02-28');
  });

  it('keeps a yearly Feb 29 bill on Feb 29 in a leap year', () => {
    expect(occurrence({ cadence: 'yearly', dueDay: 29, dueMonth: 2 }, '2028-02')).toBe('2028-02-29');
  });

  it('falls on a yearly bill own month', () => {
    expect(occurrence({ cadence: 'yearly', dueDay: 10, dueMonth: 3 }, '2027-03')).toBe('2027-03-10');
  });

  it('is null for a yearly bill in any other month', () => {
    expect(occurrence({ cadence: 'yearly', dueDay: 10, dueMonth: 3 }, '2026-12')).toBeNull();
  });
});
