export type ClockParts = {
  /** `09:42` or `21:42`: 24-hour, as the owner wants. */
  hourMinute: string;
  /** `07` */
  second: string;
  /** `Monday` */
  weekday: string;
  /** `December 14` */
  monthDay: string;
  /** Seconds since midnight, 0 to 86 399. */
  secondOfDay: number;
};

const formatters = new Map<string, { time: Intl.DateTimeFormat; date: Intl.DateTimeFormat }>();

function formattersFor(timeZone: string) {
  let found = formatters.get(timeZone);
  if (!found) {
    found = {
      time: new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      date: new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric' }),
    };
    formatters.set(timeZone, found);
  }
  return found;
}

/** The 24-hour time and the date at `now` in `timeZone`. Throws a RangeError for a zone the browser doesn't know. */
export function clockParts(now: Date, timeZone: string): ClockParts {
  const { time, date } = formattersFor(timeZone);
  const timeParts = time.formatToParts(now);
  const dateParts = date.formatToParts(now);
  const of = (parts: Intl.DateTimeFormatPart[], type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const [hour, minute, second] = (['hour', 'minute', 'second'] as const).map((type) => of(timeParts, type));
  return {
    hourMinute: `${hour}:${minute}`,
    second,
    weekday: of(dateParts, 'weekday'),
    monthDay: `${of(dateParts, 'month')} ${of(dateParts, 'day')}`,
    secondOfDay: Number(hour) * 3600 + Number(minute) * 60 + Number(second),
  };
}

/**
 * What is left of the day, in whole minutes rounded up, so it changes exactly when the clock's minute does:
 * `22 h 7 min left`, `22 h left`, `7 min left`.
 */
export function dayLeftLabel(secondOfDay: number): string {
  const minutes = Math.ceil((86_400 - secondOfDay) / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min left`;
  return m === 0 ? `${h} h left` : `${h} h ${m} min left`;
}
