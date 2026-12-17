import type { Scope } from '../../scope';
import { cryptoUsdMinor } from '../../crypto/public';
import { activeAccountViews } from '../accounts/service';
import type { RateBook } from '../fx/ratebook';
import { networthSnapshots } from '../schema';
import { netWorth } from './compute';

/** Stores today's net worth in USD: non-archived bank and cash accounts plus the wallets' crypto. A second call the same day overwrites. */
export async function takeSnapshot(scope: Scope, rates: RateBook, today: string): Promise<void> {
  const crypto = await cryptoUsdMinor(scope);
  const { totalMinor, banksMinor } = netWorth(await activeAccountViews(scope), rates, 'USD', today, crypto);
  const values = { totalUsdMinor: totalMinor, banksUsdMinor: banksMinor, cryptoUsdMinor: crypto };
  await scope.db
    .insert(networthSnapshots)
    .values({ userId: scope.userId, date: today, ...values })
    .onConflictDoUpdate({ target: [networthSnapshots.userId, networthSnapshots.date], set: values });
}
