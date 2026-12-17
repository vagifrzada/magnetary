import { and, eq, inArray, or } from 'drizzle-orm';
import type { Db } from '../../db/client';
import type { JobSpec, ModuleDeps } from '../types';
import { accounts } from '../money/schema';
import type { CryptoRuntime } from './runtime';
import { walletChains } from './schema';
import { refreshPrices } from './sync';

/** Wallets whose history is not fully loaded or whose last run was cut short, so a restart picks them up again. */
async function unfinishedWalletIds(db: Db): Promise<string[]> {
  const rows = await db
    .selectDistinct({ id: walletChains.walletId })
    .from(walletChains)
    .innerJoin(accounts, eq(accounts.id, walletChains.walletId))
    .where(
      and(
        eq(accounts.archived, false),
        or(eq(walletChains.historyDone, false), inArray(walletChains.status, ['queued', 'syncing'])),
      ),
    );
  return rows.map(({ id }) => id);
}

/**
 * The wallet sync runs every six hours and, once at start, queues the wallets that did not finish before the last
 * restart. The token price refresh runs hourly. `runtimeOf` gives the queue and the price client to use.
 */
export function cryptoJobs(runtimeOf: (deps: ModuleDeps) => CryptoRuntime): readonly JobSpec[] {
  return [
    {
      name: 'wallet sync',
      cron: '0 */6 * * *',
      run: async (deps) => runtimeOf(deps).queue.enqueueAll(),
      atStart: async (deps) => {
        const { queue } = runtimeOf(deps);
        for (const id of await unfinishedWalletIds(deps.db)) queue.enqueue(id);
      },
    },
    { name: 'price refresh', cron: '7 * * * *', run: (deps) => refreshPrices(deps.db, runtimeOf(deps).prices) },
  ];
}
