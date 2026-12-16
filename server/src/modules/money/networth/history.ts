import { addDays, type DisplayCurrency, type NetworthPoint } from '@magnetary/shared';
import { and, asc, gte, lte } from 'drizzle-orm';
import { mine, type Scope } from '../../scope';
import { loadRateBook } from '../fx/store';
import { networthSnapshots } from '../schema';

/**
 * The stored snapshots of the `days` days ending `today` (inclusive), oldest first. Only days that have a
 * snapshot appear. Each point is valued in `currency` at the rate of its own date.
 */
export async function networthHistory(
  scope: Scope,
  today: string,
  currency: DisplayCurrency,
  days: number,
): Promise<NetworthPoint[]> {
  const rows = await scope.db
    .select()
    .from(networthSnapshots)
    .where(
      and(
        mine(networthSnapshots, scope),
        gte(networthSnapshots.date, addDays(today, 1 - days)),
        lte(networthSnapshots.date, today),
      ),
    )
    .orderBy(asc(networthSnapshots.date));
  const rates = await loadRateBook(scope.db);
  return rows.map((row) => ({
    date: row.date,
    totalMinor: rates.convert(row.totalUsdMinor, 'USD', currency, row.date),
  }));
}
