import type { AccountView } from '@magnetary/shared';
import { describe, expect, it } from 'vitest';
import {
  accountLabel,
  formatDay,
  formatDayHeading,
  formatMonthName,
  formatMonthYear,
  formatShortMonth,
  formatSignedMoney,
  formatSignedPercent,
  formatSpentOfLimit,
  formatWeekday,
} from './format';

describe('formatDay', () => {
  it('writes a date as a short month and day', () => {
    expect(formatDay('2026-12-07')).toBe('Dec 7');
    expect(formatDay('2027-01-01')).toBe('Jan 1');
    expect(formatDay('2026-12-31')).toBe('Dec 31');
  });
});

describe('formatWeekday', () => {
  it('writes the short weekday of a date', () => {
    expect(formatWeekday('2026-12-12')).toBe('Sat');
    expect(formatWeekday('2027-01-01')).toBe('Fri');
  });
});

describe('formatDayHeading', () => {
  it('writes a date with its weekday', () => {
    expect(formatDayHeading('2026-12-08')).toBe('Tue, Dec 8');
    expect(formatDayHeading('2027-01-01')).toBe('Fri, Jan 1');
  });
});

describe('formatMonthName', () => {
  it('writes a month by its full name', () => {
    expect(formatMonthName('2026-12')).toBe('December');
    expect(formatMonthName('2027-01')).toBe('January');
  });
});

describe('formatShortMonth', () => {
  it('writes a month by its three-letter name', () => {
    expect(formatShortMonth('2026-12')).toBe('Dec');
    expect(formatShortMonth('2027-01')).toBe('Jan');
    expect(formatShortMonth('2026-09')).toBe('Sep');
  });
});

describe('formatMonthYear', () => {
  it('writes a month by its full name and year', () => {
    expect(formatMonthYear('2026-12')).toBe('December 2026');
    expect(formatMonthYear('2027-01')).toBe('January 2027');
  });
});

describe('formatSpentOfLimit', () => {
  it('writes the AZN symbol once, after the limit', () => {
    expect(formatSpentOfLimit(42000, 50000, 'AZN')).toBe('420.00 / 500.00 ₼');
  });

  it('writes the dollar sign on both USD amounts', () => {
    expect(formatSpentOfLimit(5000, 20000, 'USD')).toBe('$50.00 / $200.00');
  });

  it('groups thousands', () => {
    expect(formatSpentOfLimit(123456, 150000, 'AZN')).toBe('1,234.56 / 1,500.00 ₼');
  });
});

describe('accountLabel', () => {
  const account = (name: string): AccountView => ({
    id: 'acc',
    name,
    type: 'bank',
    currency: 'USD',
    balanceMinor: 0,
    archived: false,
  });

  it('adds the currency to a name that does not say it', () => {
    expect(accountLabel(account('Cash'))).toBe('Cash (USD)');
  });

  it('keeps a name that already says the currency', () => {
    expect(accountLabel(account('Kapital USD'))).toBe('Kapital USD');
  });
});

describe('formatSignedPercent', () => {
  it.each([
    [0.031, '+3.1%'],
    [-0.024, '−2.4%'],
    [2.5, '+250%'],
    [0.0004, '0%'],
    [-0.0004, '0%'],
    [0, '0%'],
    [0.1235, '+12.4%'],
    [-0.1235, '−12.4%'],
  ])('writes the fraction %s as %s', (fraction, text) => {
    expect(formatSignedPercent(fraction)).toBe(text);
  });
});

describe('formatSignedMoney', () => {
  it('puts a plus on a gain and a typographic minus on a loss, in either currency', () => {
    expect(formatSignedMoney(37400, 'USD')).toBe('+$374.00');
    expect(formatSignedMoney(-37400, 'USD')).toBe('−$374.00');
    expect(formatSignedMoney(37400, 'AZN')).toBe('+374.00 ₼');
    expect(formatSignedMoney(0, 'USD')).toBe('$0.00');
  });
});
