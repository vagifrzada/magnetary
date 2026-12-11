import type { Db } from '../../../db/client';
import { cryptoUsdMinor } from '../../../wallets/service';
import { activeAccountViews } from '../accounts/service';
import type { RateBook } from '../fx/ratebook';
import { networthSnapshots } from '../schema';
import { netWorth } from './compute';

/** Stores today's net worth in USD: non-archived bank and cash accounts plus the wallets' crypto. A second call the same day overwrites. */
export async function takeSnapshot(db: Db, rates: RateBook, today: string): Promise<void> {
  const crypto = await cryptoUsdMinor(db);
  const { totalMinor, banksMinor } = netWorth(await activeAccountViews(db), rates, 'USD', today, crypto);
  const values = { totalUsdMinor: totalMinor, banksUsdMinor: banksMinor, cryptoUsdMinor: crypto };
  await db
    .insert(networthSnapshots)
    .values({ date: today, ...values })
    .onConflictDoUpdate({ target: networthSnapshots.date, set: values });
}
