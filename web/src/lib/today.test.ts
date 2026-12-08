import { describe, expect, it } from 'vitest';
import { formatToday } from './today';

describe('formatToday', () => {
  it('formats the date as a short weekday, month and day', () => {
    expect(formatToday(new Date('2026-12-08T09:00:00Z'))).toBe('Tue, Dec 8');
  });

  it('uses the Baku calendar day, not the UTC one', () => {
    expect(formatToday(new Date('2026-12-08T19:59:59Z'))).toBe('Tue, Dec 8');
    expect(formatToday(new Date('2026-12-08T20:00:00Z'))).toBe('Wed, Dec 9');
  });

  it('defaults to the current time', () => {
    expect(formatToday()).toMatch(/^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}$/);
  });
});
