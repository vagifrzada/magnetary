/** Whole degrees with a typographic minus: `−3°`. */
export function degrees(value: number): string {
  return `${value < 0 ? '−' : ''}${Math.abs(value)}°`;
}

/** `07:23` or `17:12`, as Open-Meteo gives it: 24-hour, like the clock. */
export function clock24(hhmm: string): string {
  const [hour = '00', minute = '00'] = hhmm.split(':');
  return `${hour.padStart(2, '0')}:${minute}`;
}

const weekdayFormatter = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });

/** The short weekday of a `YYYY-MM-DD` date: `Tue`. */
export function weekdayOf(date: string): string {
  return weekdayFormatter.format(new Date(`${date}T00:00:00Z`));
}
