import { dateLocale } from '../../lib/i18n';

/** Whole degrees with a typographic minus: `−3°`. */
export function degrees(value: number): string {
  return `${value < 0 ? '−' : ''}${Math.abs(value)}°`;
}

/** `07:23` or `17:12`, as Open-Meteo gives it: 24-hour, like the clock. */
export function clock24(hhmm: string): string {
  const [hour = '00', minute = '00'] = hhmm.split(':');
  return `${hour.padStart(2, '0')}:${minute}`;
}

/** One weekday formatter per language, made once each. */
const weekdayFormatters = new Map<string, Intl.DateTimeFormat>();

/** The short weekday of a `YYYY-MM-DD` date: `Tue` (`Ç.a.`). */
export function weekdayOf(date: string): string {
  const tag = dateLocale();
  let formatter = weekdayFormatters.get(tag);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(tag, { weekday: 'short', timeZone: 'UTC' });
    weekdayFormatters.set(tag, formatter);
  }
  return formatter.format(new Date(`${date}T00:00:00Z`));
}
