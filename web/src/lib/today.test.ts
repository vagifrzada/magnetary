import { describe, expect, it } from 'vitest';
import { bakuDate, bakuHour, formatToday, msUntilBakuMidnight } from './today';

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

describe('bakuDate', () => {
  it('returns the Baku calendar date as YYYY-MM-DD', () => {
    expect(bakuDate(new Date('2026-12-08T19:59:59Z'))).toBe('2026-12-08');
    expect(bakuDate(new Date('2026-12-08T20:00:00Z'))).toBe('2026-12-09');
  });
});

describe('bakuHour', () => {
  it('returns the Baku hour, 0 to 23', () => {
    expect(bakuHour(new Date('2026-12-08T01:00:00Z'))).toBe(5);
    expect(bakuHour(new Date('2026-12-08T07:59:59Z'))).toBe(11);
    expect(bakuHour(new Date('2026-12-08T08:00:00Z'))).toBe(12);
  });

  it('is 0 at Baku midnight, not 24', () => {
    expect(bakuHour(new Date('2026-12-08T20:00:00Z'))).toBe(0);
    expect(bakuHour(new Date('2026-12-08T19:59:59Z'))).toBe(23);
  });
});

describe('msUntilBakuMidnight', () => {
  it('counts down to 20:00 UTC, which is midnight in Baku', () => {
    expect(msUntilBakuMidnight(new Date('2026-12-08T19:59:00Z'))).toBe(60_000);
    expect(msUntilBakuMidnight(new Date('2026-12-08T19:59:59.500Z'))).toBe(500);
  });

  it('is a full day right at midnight', () => {
    expect(msUntilBakuMidnight(new Date('2026-12-08T20:00:00Z'))).toBe(24 * 60 * 60 * 1000);
  });
});
