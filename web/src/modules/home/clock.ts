import { appLocale, dateLocale, tr } from '../../lib/i18n';
import { messages } from './messages';

export type ClockParts = {
  /** `09:42` or `21:42`: 24-hour, as the owner wants. */
  hourMinute: string;
  /** `07` */
  second: string;
  /** `Monday` (`Bazar ertəsi`) */
  weekday: string;
  /** `December 14` (`14 dekabr`) */
  monthDay: string;
  /** Seconds since midnight, 0 to 86 399. */
  secondOfDay: number;
};

/** One pair of formatters per language and zone, made once each. */
const formatters = new Map<string, { time: Intl.DateTimeFormat; date: Intl.DateTimeFormat }>();

/** The time is always 24-hour with western digits; the date follows the language. */
function formattersFor(timeZone: string) {
  const tag = dateLocale();
  const key = `${tag} ${timeZone}`;
  let found = formatters.get(key);
  if (!found) {
    found = {
      time: new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      date: new Intl.DateTimeFormat(tag, { timeZone, weekday: 'long', month: 'long', day: 'numeric' }),
    };
    formatters.set(key, found);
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
  const az = appLocale() === 'az';
  const weekday = of(dateParts, 'weekday');
  return {
    hourMinute: `${hour}:${minute}`,
    second,
    // Azerbaijani writes the day first and the weekday in lowercase ('bazar ertəsi'), so it is capitalized for the tile.
    weekday: az ? weekday.charAt(0).toLocaleUpperCase('az') + weekday.slice(1) : weekday,
    monthDay: az
      ? `${of(dateParts, 'day')} ${of(dateParts, 'month')}`
      : `${of(dateParts, 'month')} ${of(dateParts, 'day')}`,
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
  const t = tr(messages);
  if (h === 0) return t.minutesLeft(m);
  return m === 0 ? t.hoursLeft(h) : t.hoursMinutesLeft(h, m);
}
