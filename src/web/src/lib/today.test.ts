import { describe, expect, it } from 'vitest';
import { formatToday, msUntilMidnight, setAppTimeZone, zoneDate, zoneHour } from './today';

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

describe('zoneDate', () => {
  it('returns the Baku calendar date as YYYY-MM-DD', () => {
    expect(zoneDate(new Date('2026-12-08T19:59:59Z'))).toBe('2026-12-08');
    expect(zoneDate(new Date('2026-12-08T20:00:00Z'))).toBe('2026-12-09');
  });
});

describe('zoneHour', () => {
  it('returns the Baku hour, 0 to 23', () => {
    expect(zoneHour(new Date('2026-12-08T01:00:00Z'))).toBe(5);
    expect(zoneHour(new Date('2026-12-08T07:59:59Z'))).toBe(11);
    expect(zoneHour(new Date('2026-12-08T08:00:00Z'))).toBe(12);
  });

  it('is 0 at Baku midnight, not 24', () => {
    expect(zoneHour(new Date('2026-12-08T20:00:00Z'))).toBe(0);
    expect(zoneHour(new Date('2026-12-08T19:59:59Z'))).toBe(23);
  });
});

describe('msUntilMidnight', () => {
  it('counts down to 20:00 UTC, which is midnight in Baku', () => {
    expect(msUntilMidnight(new Date('2026-12-08T19:59:00Z'))).toBe(60_000);
    expect(msUntilMidnight(new Date('2026-12-08T19:59:59.500Z'))).toBe(500);
  });

  it('is a full day right at midnight', () => {
    expect(msUntilMidnight(new Date('2026-12-08T20:00:00Z'))).toBe(24 * 60 * 60 * 1000);
  });
});

describe('setAppTimeZone', () => {
  it('moves the date, the hour and midnight to the zone it is given', () => {
    const moment = new Date('2026-12-08T03:00:00Z');
    setAppTimeZone('America/New_York');

    expect(zoneDate(moment)).toBe('2026-12-07');
    expect(zoneHour(moment)).toBe(22);
    expect(formatToday(moment)).toBe('Mon, Dec 7');
    expect(msUntilMidnight(moment)).toBe(2 * 60 * 60 * 1000);
  });

  it('ignores a name the browser does not know', () => {
    setAppTimeZone('Mars/Olympus');

    expect(zoneDate(new Date('2026-12-08T19:59:59Z'))).toBe('2026-12-08');
  });
});
