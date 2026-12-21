export type Clock = {
  today(): string;
  now(): Date;
  /** The calendar date of `moment` in the app's time zone (YYYY-MM-DD). */
  dayOf(moment: Date): string;
  /** Minutes since midnight now, in the clock's zone (0 to 1439). */
  minuteOfDay(): number;
  /** Minutes since midnight at `moment`, in the clock's zone (0 to 1439). */
  minuteOf(moment: Date): number;
};
export type FixedClock = Clock & { advance(ms: number): void };

const DAY_MS = 24 * 60 * 60 * 1000;

/** today() is the calendar date in `tz` (YYYY-MM-DD), not the UTC date. */
export function systemClock(tz: string, nowFn: () => Date = () => new Date()): Clock {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const dayOf = (moment: Date) => {
    const parts = Object.fromEntries(format.formatToParts(moment).map((p) => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
  const minuteOf = (moment: Date) => {
    const parts = Object.fromEntries(time.formatToParts(moment).map((p) => [p.type, p.value]));
    return Number(parts.hour) * 60 + Number(parts.minute);
  };
  return { today: () => dayOf(nowFn()), now: () => nowFn(), dayOf, minuteOfDay: () => minuteOf(nowFn()), minuteOf };
}

/** The same moments as `base` (it keeps moving, or stays fixed, with it), read in the zone `tz`. */
export function zonedClock(base: Clock, tz: string): Clock {
  return systemClock(tz, () => base.now());
}

/** A test clock that starts at a moment where today() is `date` in `tz` and only moves when advanced. */
export function fixedClock(date: string, tz = 'Asia/Baku'): FixedClock {
  let current = new Date(`${date}T12:00:00Z`);
  const clock = systemClock(tz, () => current);
  // Noon UTC is on `date` for most zones; zones far east or west need a day either way.
  while (clock.today() < date) current = new Date(current.getTime() + DAY_MS);
  while (clock.today() > date) current = new Date(current.getTime() - DAY_MS);
  return {
    ...clock,
    advance(ms) {
      current = new Date(current.getTime() + ms);
    },
  };
}
