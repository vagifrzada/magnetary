// Calendar dates are 'YYYY-MM-DD' strings and months 'YYYY-MM', read in UTC so the day stays as stored.

const headingFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const monthYearFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const monthNameFormatter = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });

/** '2026-12-08' → 'Tue, Dec 8' */
export function formatDayHeading(date: string): string {
  return headingFormatter.format(new Date(`${date}T00:00:00Z`));
}

/** '2026-12' → 'December 2026' */
export function formatMonthYear(month: string): string {
  return monthYearFormatter.format(new Date(`${month}-01T00:00:00Z`));
}

/** '2026-11' → 'November' */
export function monthName(month: string): string {
  return monthNameFormatter.format(new Date(`${month}-01T00:00:00Z`));
}

/** ('2026-01', -1) → '2025-12' */
export function shiftMonth(month: string, by: number): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  const index = year * 12 + (number - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}
