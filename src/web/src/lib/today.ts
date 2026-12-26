import { isTimeZone } from '@magnetary/shared';
import { dateLocale } from './i18n';

/**
 * The zone "today" is read in: the person's own, set by `MeProvider` from `GET /api/auth/me` before anything draws.
 * Until then (the login pages, which show no dates) it is the browser's.
 */
let zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Sets the zone every helper below reads dates and hours in. A name `Intl` does not know is ignored. */
export function setAppTimeZone(next: string): void {
  if (next !== zone && isTimeZone(next)) zone = next;
}

export function getAppTimeZone(): string {
  return zone;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${zone}|${JSON.stringify(options)}`;
  let found = formatters.get(key);
  if (!found) {
    found = new Intl.DateTimeFormat(locale, { ...options, timeZone: zone });
    formatters.set(key, found);
  }
  return found;
}

/** The top bar date, for example "Tue, Dec 8" ("çərşənbə axşamı, 8 dek"), on the calendar of the app's zone. */
export function formatToday(now: Date = new Date()): string {
  return formatter(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric' }).format(now);
}

/** The calendar date in the app's zone as `YYYY-MM-DD`. */
export function zoneDate(now: Date = new Date()): string {
  return formatter('en-CA', {}).format(now);
}

/** Milliseconds from `now` to the next midnight in the app's zone. */
export function msUntilMidnight(now: Date = new Date()): number {
  const parts = formatter('en-US', {
    hourCycle: 'h23',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const elapsed = ((part('hour') * 60 + part('minute')) * 60 + part('second')) * 1000 + now.getMilliseconds();
  return 24 * 60 * 60 * 1000 - elapsed;
}

/** The hour on the app zone's clock, 0 to 23. */
export function zoneHour(now: Date = new Date()): number {
  return Number(formatter('en-US', { hourCycle: 'h23', hour: 'numeric' }).format(now));
}

/** The 24-hour time on the app zone's clock, '09:42'. */
export function zoneTime(now: Date = new Date()): string {
  return formatter('en-US', { hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(now);
}
