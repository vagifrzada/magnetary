const COUNT_WORDS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/** What Home says to open the day: a hello for the hour in Baku, and how many to-dos are left. */
export function greeting(hour: number, open: number, total: number): { hello: string; line: string } {
  const hello = hour >= 5 && hour <= 11 ? 'Morning.' : hour >= 12 && hour <= 17 ? 'Afternoon.' : 'Evening.';
  if (total === 0) return { hello, line: 'Nothing on today’s list yet.' };
  if (open === 0) return { hello, line: 'All done for today.' };
  if (open === 1) return { hello, line: 'One thing left today.' };
  return { hello, line: `${COUNT_WORDS[open - 1] ?? open} things left today.` };
}
