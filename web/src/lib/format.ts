import { formatMoney, type AccountView, type DisplayCurrency } from '@board/shared';

// Calendar dates are 'YYYY-MM-DD' strings and months 'YYYY-MM', so they are read and written in UTC to
// keep the day as stored.

const dayFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const dayHeadingFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const monthFormatter = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
const monthYearFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** '2026-12-07' → 'Dec 7' */
export function formatDay(date: string): string {
  return dayFormatter.format(new Date(`${date}T00:00:00Z`));
}

/** '2026-12-08' → 'Tue, Dec 8' */
export function formatDayHeading(date: string): string {
  return dayHeadingFormatter.format(new Date(`${date}T00:00:00Z`));
}

/** '2026-12' → 'December' */
export function formatMonthName(month: string): string {
  return monthFormatter.format(new Date(`${month}-01T00:00:00Z`));
}

/** '2026-12' → 'December 2026' */
export function formatMonthYear(month: string): string {
  return monthYearFormatter.format(new Date(`${month}-01T00:00:00Z`));
}

/** '420.00 / 500.00 ₼' or '$50.00 / $200.00': the ₼ sign trails, so it is written once, after the limit. */
export function formatSpentOfLimit(
  spentMinor: number,
  limitMinor: number,
  currency: DisplayCurrency,
): string {
  const spent = formatMoney(spentMinor, currency);
  return `${currency === 'AZN' ? spent.replace(/ ₼$/, '') : spent} / ${formatMoney(limitMinor, currency)}`;
}

/** 'Cash (AZN)', but just 'Kapital USD' when the name already says the currency. */
export function accountLabel(account: AccountView): string {
  return new RegExp(`\\b${account.currency}\\b`).test(account.name)
    ? account.name
    : `${account.name} (${account.currency})`;
}
