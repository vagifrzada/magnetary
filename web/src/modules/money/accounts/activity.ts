import { addDays, lastDayOfMonth, monthOf, type TransactionView } from '@magnetary/shared';

export type MonthTotals = {
  /** Everything that came into the account, transfers in included. */
  inMinor: number;
  /** Everything that left it, as a positive number. */
  outMinor: number;
  /** In less out: how far the balance moved over the month. */
  netMinor: number;
};

export type DayBalance = { day: string; balanceMinor: number };

export type DayGroup = { date: string; rows: TransactionView[]; netMinor: number };

/** The account's rows dated in `month`, in the order they came. */
export function rowsOfMonth(rows: TransactionView[], month: string): TransactionView[] {
  return rows.filter((row) => monthOf(row.date) === month);
}

export function monthTotals(rows: TransactionView[]): MonthTotals {
  let inMinor = 0;
  let outMinor = 0;
  for (const row of rows) {
    if (row.amountMinor > 0) inMinor += row.amountMinor;
    else outMinor -= row.amountMinor;
  }
  return { inMinor, outMinor, netMinor: inMinor - outMinor };
}

/** The rows under their day, as they came (newest day first), each day with what it added up to. */
export function groupByDay(rows: TransactionView[]): DayGroup[] {
  const groups = new Map<string, DayGroup>();
  for (const row of rows) {
    const group = groups.get(row.date) ?? { date: row.date, rows: [], netMinor: 0 };
    group.rows.push(row);
    group.netMinor += row.amountMinor;
    groups.set(row.date, group);
  }
  return [...groups.values()];
}

/**
 * The balance at the end of each day of `month`, from its first day to its last (to `today` in the current month),
 * worked back from the balance now: a day closes with the balance now less every row dated after it. A month that
 * has not begun has no days.
 */
export function dayBalances(
  allRows: TransactionView[],
  balanceMinor: number,
  month: string,
  today: string,
): DayBalance[] {
  const first = `${month}-01`;
  const last = month === monthOf(today) ? today : `${month}-${String(lastDayOfMonth(month)).padStart(2, '0')}`;
  if (last < first) return [];
  const netByDay = new Map<string, number>();
  let running = balanceMinor;
  for (const row of allRows) {
    netByDay.set(row.date, (netByDay.get(row.date) ?? 0) + row.amountMinor);
    if (row.date > last) running -= row.amountMinor;
  }
  const days: DayBalance[] = [];
  for (let day = last; day >= first; day = addDays(day, -1)) {
    days.push({ day, balanceMinor: running });
    running -= netByDay.get(day) ?? 0;
  }
  return days.reverse();
}
