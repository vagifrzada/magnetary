export type Clock = { today(): string; now(): Date };
export type FixedClock = Clock & { advance(ms: number): void };

/** today() is the calendar date in `tz` (YYYY-MM-DD), not the UTC date. */
export function systemClock(tz: string, nowFn: () => Date = () => new Date()): Clock {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  return {
    today() {
      const parts = Object.fromEntries(format.formatToParts(nowFn()).map((p) => [p.type, p.value]));
      return `${parts.year}-${parts.month}-${parts.day}`;
    },
    now: () => nowFn(),
  };
}

/** A test clock that starts at noon UTC on `date` and only moves when advanced. */
export function fixedClock(date: string): FixedClock {
  let current = new Date(`${date}T12:00:00Z`);
  return {
    ...systemClock('UTC', () => current),
    advance(ms) {
      current = new Date(current.getTime() + ms);
    },
  };
}
