import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Chain } from '@magnetary/shared';
import { walletChains } from '../src/db/schema';
import { INTERRUPTED_ERROR, settleChainsAtBoot } from '../src/modules/crypto/boot';
import { resetDb, testDeps } from './helpers';
import { ETH_ADDRESS, seedWallet, SOL_ADDRESS } from './wallet-fixtures';

type Status = 'queued' | 'syncing' | 'ok' | 'error';

async function setup() {
  const { db } = await testDeps();
  return { db };
}

type Db = Awaited<ReturnType<typeof setup>>['db'];

/** A wallet with its one chain row in `status`, and a cursor of `c7` so a test can see that nothing else moved. */
async function walletIn(db: Db, status: Status, options: { archived?: boolean; address?: string } = {}) {
  const { archived = false, address = SOL_ADDRESS } = options;
  const id = await seedWallet(db, { label: `${status}-${archived}`, address, archived });
  await db
    .update(walletChains)
    .set({ status, cursor: 'c7', ...(status === 'error' ? { error: 'Helius is busy.' } : {}) })
    .where(eq(walletChains.walletId, id));
  return id;
}

const chainRow = async (db: Db, walletId: string, chain: Chain = 'solana') =>
  (
    await db
      .select()
      .from(walletChains)
      .where(and(eq(walletChains.walletId, walletId), eq(walletChains.chain, chain)))
  )[0]!;

beforeEach(async () => {
  await resetDb((await setup()).db);
});

describe('settleChainsAtBoot', () => {
  it('rests an archived wallet’s waiting chains', async () => {
    const { db } = await setup();
    const queued = await walletIn(db, 'queued', { archived: true });
    const syncing = await walletIn(db, 'syncing', { archived: true, address: ETH_ADDRESS });
    await db.update(walletChains).set({ error: 'Earlier failure' }).where(eq(walletChains.walletId, queued));

    for (const jobsEnabled of [true, false]) {
      await settleChainsAtBoot(db, { jobsEnabled });
      expect(await chainRow(db, queued)).toMatchObject({ status: 'ok', cursor: 'c7', error: 'Earlier failure' });
      expect(await chainRow(db, syncing)).toMatchObject({ status: 'ok', cursor: 'c7' });
      await db.update(walletChains).set({ status: 'queued' }).where(eq(walletChains.walletId, queued));
      await db.update(walletChains).set({ status: 'syncing' }).where(eq(walletChains.walletId, syncing));
    }
  });

  it('puts an active wallet’s syncing chains back in the queue when jobs are on', async () => {
    const { db } = await setup();
    const syncing = await walletIn(db, 'syncing');
    const queued = await walletIn(db, 'queued', { address: ETH_ADDRESS });

    await settleChainsAtBoot(db, { jobsEnabled: true });

    expect(await chainRow(db, syncing)).toMatchObject({ status: 'queued', cursor: 'c7', error: null });
    expect(await chainRow(db, queued)).toMatchObject({ status: 'queued', cursor: 'c7' });
  });

  it('marks an active wallet’s queued and syncing chains interrupted when jobs are off', async () => {
    const { db } = await setup();
    const syncing = await walletIn(db, 'syncing');
    const queued = await walletIn(db, 'queued', { address: ETH_ADDRESS });

    await settleChainsAtBoot(db, { jobsEnabled: false });

    expect(INTERRUPTED_ERROR).toBe('The last sync was interrupted. Refresh to try again.');
    for (const id of [syncing, queued]) {
      expect(await chainRow(db, id)).toMatchObject({ status: 'error', error: INTERRUPTED_ERROR, cursor: 'c7' });
    }
  });

  it('leaves ok and error chains alone', async () => {
    const { db } = await setup();
    const ok = await walletIn(db, 'ok');
    const failed = await walletIn(db, 'error', { address: ETH_ADDRESS });
    const archivedFailed = await walletIn(db, 'error', {
      archived: true,
      address: '0x1111111111111111111111111111111111111111',
    });

    for (const jobsEnabled of [true, false]) {
      await settleChainsAtBoot(db, { jobsEnabled });
      expect(await chainRow(db, ok)).toMatchObject({ status: 'ok', cursor: 'c7', error: null });
      expect(await chainRow(db, failed)).toMatchObject({ status: 'error', error: 'Helius is busy.', cursor: 'c7' });
      expect(await chainRow(db, archivedFailed)).toMatchObject({ status: 'error', error: 'Helius is busy.' });
    }
  });
});
