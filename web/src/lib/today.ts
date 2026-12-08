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
