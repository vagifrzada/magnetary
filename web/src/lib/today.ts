const formatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'Asia/Baku',
});

/** The top bar date, for example "Tue, Dec 8", on the Baku calendar. */
export function formatToday(now: Date = new Date()): string {
  return formatter.format(now);
}

const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku' });

/** The Baku calendar date as `YYYY-MM-DD`. */
export function bakuDate(now: Date = new Date()): string {
  return dateFormatter.format(now);
}

const clockFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Baku',
  hourCycle: 'h23',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

/** Milliseconds from `now` to the next midnight in Baku. */
export function msUntilBakuMidnight(now: Date = new Date()): number {
  const parts = clockFormatter.formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const elapsed =
    ((part('hour') * 60 + part('minute')) * 60 + part('second')) * 1000 + now.getMilliseconds();
  return 24 * 60 * 60 * 1000 - elapsed;
}

const hourFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baku', hourCycle: 'h23', hour: 'numeric' });

/** The hour on the Baku clock, 0 to 23. */
export function bakuHour(now: Date = new Date()): number {
  return Number(hourFormatter.format(now));
}
