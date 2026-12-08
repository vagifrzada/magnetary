import { formatMoney, type DisplayCurrency } from '@board/shared';

// Calendar dates are 'YYYY-MM-DD' strings, so they are read and written in UTC to keep the day as stored.

const dayFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const monthFormatter = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });

/** '2026-12-07' → 'Dec 7' */
export function formatDay(date: string): string {
  return dayFormatter.format(new Date(`${date}T00:00:00Z`));
}

/** '2026-12' → 'December' */
export function formatMonthName(month: string): string {
  return monthFormatter.format(new Date(`${month}-01T00:00:00Z`));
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
