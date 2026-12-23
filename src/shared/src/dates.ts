// Dates are 'YYYY-MM-DD' strings and months 'YYYY-MM'. Arithmetic runs in UTC so no local
// timezone or DST shift can move a calendar date.

/** The years the app takes, 1900 to 2999, so arithmetic on any date or period that got in stays within four digits. */
export function inYears(key: string): boolean {
  return /^(19|2\d)\d{2}/.test(key);
}

export function monthOf(date: string): string {
  return date.slice(0, 7);
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function lastDayOfMonth(month: string): number {
  const [year, m] = month.split('-').map(Number);
  return new Date(Date.UTC(year, m, 0)).getUTCDate();
}

/** The `count` months ending with `month`, oldest first. */
export function monthsBack(month: string, count: number): string[] {
  const [year, m] = month.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(year, m - 1 - (count - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

/** 1 for Monday … 7 for Sunday (ISO 8601). */
export function isoWeekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
}

/** The same day of the previous month, or its last day when that month is shorter: 2026-03-31 → 2026-02-28. */
export function sameDayLastMonth(date: string): string {
  const last = monthsBack(monthOf(date), 2)[0]!;
  return `${last}-${String(Math.min(Number(date.slice(8)), lastDayOfMonth(last))).padStart(2, '0')}`;
}
