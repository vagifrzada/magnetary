import { describe, expect, it } from 'vitest';
import { clock24, degrees, weekdayOf } from './format';

describe('degrees', () => {
  it('writes whole degrees with a typographic minus below zero', () => {
    expect(degrees(7)).toBe('7°');
    expect(degrees(0)).toBe('0°');
    expect(degrees(-3)).toBe('−3°');
  });
});

describe('clock24', () => {
  it('keeps a 24-hour time as it is and pads a single-digit hour', () => {
    expect(clock24('17:12')).toBe('17:12');
    expect(clock24('7:23')).toBe('07:23');
    expect(clock24('00:05')).toBe('00:05');
  });
});

describe('weekdayOf', () => {
  it('names the weekday of a date, whatever the time zone of the browser', () => {
    expect(weekdayOf('2026-12-14')).toBe('Mon');
    expect(weekdayOf('2026-12-15')).toBe('Tue');
    expect(weekdayOf('2026-12-20')).toBe('Sun');
  });
});
