import { activeFromOnCreate } from '@magnetary/shared';
import { categoryIdByName } from '../money/public';
import type { ModuleDeps } from '../types';
import { scheduleColumns } from './bills/service';
import { bills } from './schema';

const DEFAULT_BILLS = [
  { name: 'Claude', amountMinor: 10000 },
  { name: 'Spotify', amountMinor: 750 },
];

/**
 * Adds the default bills (monthly, due on the 1st, on from this month, in USD, in Subscriptions, no account) on a first install: while
 * there is no bill and an expense category named Subscriptions exists. A bill cannot be deleted, so a database that has
 * had bills never gets them again. The registry runs it after money's category seed.
 */
export async function seedDefaultBills({ db, clock }: ModuleDeps): Promise<void> {
  await db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: bills.id }).from(bills).limit(1);
    if (existing) return;
    const subscriptions = await categoryIdByName(tx, 'Subscriptions', 'expense');
    if (!subscriptions) return;
    await tx.insert(bills).values(
      DEFAULT_BILLS.map((bill) => ({
        ...bill,
        currency: 'USD' as const,
        categoryId: subscriptions,
        ...scheduleColumns({ kind: 'monthly', day: 1 }),
        activeFrom: activeFromOnCreate('month', clock.today()),
      })),
    );
  });
}
