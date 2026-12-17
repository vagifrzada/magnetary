import { describe, expect, it } from 'vitest';
import { clockParts } from './clock';

const BAKU = 'Asia/Baku';

describe('clockParts', () => {
  it('writes the time in 24 hours with the minutes and two-digit seconds apart', () => {
    // Baku is UTC+4 all year.
    expect(clockParts(new Date('2026-12-14T05:42:07Z'), BAKU)).toEqual({
      hourMinute: '09:42',
      second: '07',
      weekday: 'Monday',
      monthDay: 'December 14',
      secondOfDay: 9 * 3600 + 42 * 60 + 7,
    });
    expect(clockParts(new Date('2026-12-14T17:42:30Z'), BAKU)).toMatchObject({ hourMinute: '21:42', second: '30' });
  });

  it('starts the day at 00, never 24, and never writes AM or PM', () => {
    const justAfterMidnight = clockParts(new Date('2026-12-13T20:05:00Z'), BAKU);

    expect(justAfterMidnight).toMatchObject({ hourMinute: '00:05', second: '00', weekday: 'Monday', secondOfDay: 300 });
    for (const instant of ['2026-12-14T08:00:00Z', '2026-12-14T11:30:00Z', '2026-12-14T19:59:59Z']) {
      const { hourMinute, second } = clockParts(new Date(instant), BAKU);
      expect(hourMinute).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
      expect(second).toMatch(/^[0-5]\d$/);
    }
  });

  it('gives the time and the date of the zone asked for, not of the browser', () => {
    const instant = new Date('2026-12-14T22:00:00Z');

    expect(clockParts(instant, BAKU)).toMatchObject({
      hourMinute: '02:00',
      weekday: 'Tuesday',
      monthDay: 'December 15',
    });
    expect(clockParts(instant, 'America/New_York')).toMatchObject({
      hourMinute: '17:00',
      weekday: 'Monday',
      monthDay: 'December 14',
    });
  });

  it('throws a RangeError for a zone the browser does not know', () => {
    expect(() => clockParts(new Date(), 'Mars/Olympus')).toThrow(RangeError);
  });
});
