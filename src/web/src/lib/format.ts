import { formatMoney, type AccountView, type Currency, type DisplayCurrency } from '@magnetary/shared';
import { appLocale, dateLocale } from './i18n';

// Calendar dates are 'YYYY-MM-DD' strings and months 'YYYY-MM', so they are read and written in UTC to
// keep the day as stored.

/** Date formatters per language and options, made once each. */
const formatters = new Map<string, Intl.DateTimeFormat>();

function dateFormat(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const tag = dateLocale();
  const key = `${tag} ${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(tag, { ...options, timeZone: 'UTC' });
    formatters.set(key, formatter);
  }
  return formatter;
}

/** Azerbaijani month and weekday names are lowercase; one that starts a label is capitalized ('Dekabr 2026'). */
function capitalized(text: string): string {
  return appLocale() === 'az' ? text.charAt(0).toLocaleUpperCase('az') + text.slice(1) : text;
}

const dayOf = (date: string) => new Date(`${date}T00:00:00Z`);
const monthOf = (month: string) => new Date(`${month}-01T00:00:00Z`);

/** '2026-12-07' → 'Dec 7' ('7 dek') */
export function formatDay(date: string): string {
  return dateFormat({ month: 'short', day: 'numeric' }).format(dayOf(date));
}

/** '2026-12-12' → 'Sat' ('Ş.') */
export function formatWeekday(date: string): string {
  return dateFormat({ weekday: 'short' }).format(dayOf(date));
}

/** '2026-12-12' → 'Saturday' ('Şənbə') */
export function formatWeekdayLong(date: string): string {
  return capitalized(dateFormat({ weekday: 'long' }).format(dayOf(date)));
}

/** '2026-12-08' → 'Tue, Dec 8' ('8 dekabr, çərşənbə axşamı') */
export function formatDayHeading(date: string): string {
  const options: Intl.DateTimeFormatOptions =
    appLocale() === 'az'
      ? { weekday: 'long', day: 'numeric', month: 'long' }
      : { weekday: 'short', month: 'short', day: 'numeric' };
  return dateFormat(options).format(dayOf(date));
}

/** '2026-12-19' → 'Sat, Dec 19, 2026' ('19 dekabr 2026, şənbə') */
export function formatFullDate(date: string): string {
  const options: Intl.DateTimeFormatOptions =
    appLocale() === 'az'
      ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
      : { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' };
  return dateFormat(options).format(dayOf(date));
}

/** '2026-12' → 'December' ('Dekabr') */
export function formatMonthName(month: string): string {
  return capitalized(dateFormat({ month: 'long' }).format(monthOf(month)));
}

/** '2026-12' → 'Dec' ('Dek') */
export function formatShortMonth(month: string): string {
  return capitalized(dateFormat({ month: 'short' }).format(monthOf(month)));
}

/** '2026-12' → 'December 2026' ('Dekabr 2026') */
export function formatMonthYear(month: string): string {
  return capitalized(dateFormat({ month: 'long', year: 'numeric' }).format(monthOf(month)));
}

/** '420.00 / 500.00 ₼' or '$50.00 / $200.00': the ₼ sign trails, so it is written once, after the limit. */
export function formatSpentOfLimit(spentMinor: number, limitMinor: number, currency: DisplayCurrency): string {
  const spent = formatMoney(spentMinor, currency);
  return `${currency === 'AZN' ? spent.replace(/ ₼$/, '') : spent} / ${formatMoney(limitMinor, currency)}`;
}

/** 'Cash (AZN)', but just 'Kapital USD' when the name already says the currency. */
export function accountLabel(account: AccountView): string {
  return new RegExp(`\\b${account.currency}\\b`).test(account.name)
    ? account.name
    : `${account.name} (${account.currency})`;
}

const percentFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

/** A fraction as a signed percentage with at most one decimal and a typographic minus: 0.031 → '+3.1%'. */
export function formatSignedPercent(fraction: number): string {
  const rounded = Math.round(Math.abs(fraction) * 1000) / 10;
  const sign = rounded === 0 ? '' : fraction < 0 ? '−' : '+';
  return `${sign}${percentFormatter.format(rounded)}%`;
}

/** An amount with its sign, and a typographic minus: '+$374.00', '−374.00 ₼'. Zero has none. */
export function formatSignedMoney(minor: number, currency: Currency): string {
  if (minor === 0) return formatMoney(0, currency);
  return `${minor > 0 ? '+' : '−'}${formatMoney(Math.abs(minor), currency)}`;
}
