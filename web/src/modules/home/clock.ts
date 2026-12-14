export type ClockParts = {
  /** `09:42` or `21:42`: 24-hour, as the owner wants. */
  hourMinute: string;
  /** `07` */
  second: string;
  /** `Monday, December 14` */
  date: string;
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

/** The 24-hour time and the full date at `now` in `timeZone`. Throws a RangeError for a zone the browser doesn't know. */
export function clockParts(now: Date, timeZone: string): ClockParts {
  const { time, date } = formattersFor(timeZone);
  const parts = time.formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    hourMinute: `${part('hour')}:${part('minute')}`,
    second: part('second'),
    date: date.format(now),
  };
}
