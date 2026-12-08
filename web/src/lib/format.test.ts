import { describe, expect, it } from 'vitest';
import { formatDay, formatMonthName, formatSpentOfLimit } from './format';

describe('formatDay', () => {
  it('writes a date as a short month and day', () => {
    expect(formatDay('2026-12-07')).toBe('Dec 7');
    expect(formatDay('2027-01-01')).toBe('Jan 1');
    expect(formatDay('2026-12-31')).toBe('Dec 31');
  });
});

describe('formatMonthName', () => {
  it('writes a month by its full name', () => {
    expect(formatMonthName('2026-12')).toBe('December');
    expect(formatMonthName('2027-01')).toBe('January');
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
