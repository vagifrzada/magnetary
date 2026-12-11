import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { accounts } from '../money/schema';
import type { BootContext } from '../types';
import { walletChains } from './schema';

export const INTERRUPTED_ERROR = 'The last sync was interrupted. Refresh to try again.';

/**
 * Settles the chains a restart left in `queued` or `syncing`, so no wallet waits forever. An archived wallet's chains
 * rest as `ok`. An active wallet's `syncing` chains go back to `queued` when the jobs run, because the wallet sync's
 * start-up pass queues them again; with the jobs off nothing would, so its `queued` and `syncing` chains become an
 * error that says so, and Refresh works again. `ok` and `error` chains stay as they are. A database update only.
 */
export async function settleChainsAtBoot(db: Db, { jobsEnabled }: BootContext): Promise<void> {
  const waiting = inArray(walletChains.status, ['queued', 'syncing']);
  const archivedIds = db.select({ id: accounts.id }).from(accounts).where(eq(accounts.archived, true));
  await db
    .update(walletChains)
    .set({ status: 'ok' })
    .where(and(waiting, inArray(walletChains.walletId, archivedIds)));
  // Only active wallets are left waiting now.
  if (jobsEnabled) {
    await db.update(walletChains).set({ status: 'queued' }).where(eq(walletChains.status, 'syncing'));
  } else {
    await db.update(walletChains).set({ status: 'error', error: INTERRUPTED_ERROR }).where(waiting);
  }
}
