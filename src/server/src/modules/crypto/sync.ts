import { CHAINS, type Chain } from '@magnetary/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Clock } from '../../clock';
import type { Db } from '../../db/client';
import { accounts } from '../money/schema';
import { priceId, type PriceClient } from './prices';
import { tokenMeta, walletChains, walletTokens, walletTransfers, wallets } from './schema';
import { MissingKeyError, ProviderError, type ChainProvider, type ChainTransfer } from './types';
import { usdMinorOf } from './units';

/** Most history pages one run reads; the rest waits for the next run, so one big wallet does not hold up the queue. */
const MAX_HISTORY_PAGES = 50;
/** Most transfers or token ids priced in one call. */
const PRICE_BATCH = 100;
const GENERIC_ERROR = 'Couldn’t sync. Try again later.';
const STUCK_ERROR = 'The provider’s history stopped moving forward. Try again later.';

export type SyncProviders = { solana: ChainProvider; evm: ChainProvider };

export type SyncQueue = {
  /** Queues a wallet. A wallet that is already queued or running is not queued twice; one with history left queues itself again. */
  enqueue(walletId: string): void;
  /** Queues every non-archived wallet. */
  enqueueAll(): void;
  /** Resolves when nothing is queued or running. */
  idle(): Promise<void>;
};

export type SyncDeps = {
  db: Db;
  providers: SyncProviders;
  prices: PriceClient;
  clock: Clock;
  /** Where unexpected failures go; they are never shown to the user. Default `console.error`. */
  log?: (message: string, error: unknown) => void;
};

/** The text a chain row shows: a provider's own message, or a generic one for anything unexpected. */
function messageOf(error: unknown): string {
  return error instanceof MissingKeyError || error instanceof ProviderError ? error.message : GENERIC_ERROR;
}

/**
 * Re-prices every stored token, `PRICE_BATCH` ids per call. A token the reply has no quote for keeps its stored price and
 * value, so one missed quote does not zero it; only a full wallet sync may clear a price. A row whose amount changed
 * since it was read is left for that sync's own pricing.
 */
export async function refreshPrices(db: Db, prices: PriceClient): Promise<void> {
  const rows = await db.select().from(walletTokens);
  const ids = [...new Set(rows.map((row) => priceId(row.chain, row.token)))];
  for (let start = 0; start < ids.length; start += PRICE_BATCH) {
    const chunk = new Set(ids.slice(start, start + PRICE_BATCH));
    const quotes = await prices.current([...chunk]);
    for (const row of rows) {
      const id = priceId(row.chain, row.token);
      if (!chunk.has(id)) continue;
      const price = quotes.get(id);
      if (price === undefined) continue;
      const valueUsdMinor = usdMinorOf(row.amountRaw, row.decimals, price);
      await db
        .update(walletTokens)
        .set({ priceUsd: valueUsdMinor === null ? null : price, valueUsdMinor })
        .where(
          and(
            eq(walletTokens.walletId, row.walletId),
            eq(walletTokens.chain, row.chain),
            eq(walletTokens.token, row.token),
            eq(walletTokens.amountRaw, row.amountRaw),
          ),
        );
    }
  }
}

export function createSyncQueue({
  db,
  providers,
  prices,
  clock,
  log = (m, e) => console.error(m, e),
}: SyncDeps): SyncQueue {
  const setChain = (walletId: string, chain: Chain, values: Partial<typeof walletChains.$inferInsert>) =>
    db
      .update(walletChains)
      .set(values)
      .where(and(eq(walletChains.walletId, walletId), eq(walletChains.chain, chain)));

  /** Replaces what the chain holds with what the provider reports now, priced. A failure before the write keeps the old rows. */
  async function syncHoldings(
    provider: ChainProvider,
    walletId: string,
    userId: string,
    address: string,
    chain: Chain,
  ) {
    const holdings = await provider.holdings(address, chain);
    const quotes = await prices.current(holdings.map((holding) => priceId(chain, holding.token)));
    const updatedAt = clock.now();
    const rows = holdings.map((holding) => {
      const price = quotes.get(priceId(chain, holding.token));
      // A value too large to store makes the token unpriced, not the whole chain a failure.
      const valueUsdMinor = price === undefined ? null : usdMinorOf(holding.amountRaw, holding.decimals, price);
      return {
        walletId,
        userId,
        chain,
        ...holding,
        priceUsd: valueUsdMinor === null ? null : price!,
        valueUsdMinor,
        updatedAt,
      };
    });
    await db.transaction(async (tx) => {
      await tx.delete(walletTokens).where(and(eq(walletTokens.walletId, walletId), eq(walletTokens.chain, chain)));
      if (rows.length > 0) await tx.insert(walletTokens).values(rows);
    });
  }

  /** Fills a blank symbol from what the wallet holds now, else from the token cache; with neither it stays blank. */
  async function withSymbols(walletId: string, chain: Chain, transfers: ChainTransfer[]): Promise<ChainTransfer[]> {
    const blank = [...new Set(transfers.filter((t) => t.symbol === '').map((t) => t.token))];
    if (blank.length === 0) return transfers;
    const cached = await db
      .select({ token: tokenMeta.token, symbol: tokenMeta.symbol })
      .from(tokenMeta)
      .where(and(eq(tokenMeta.chain, chain), inArray(tokenMeta.token, blank)));
    const held = await db
      .select({ token: walletTokens.token, symbol: walletTokens.symbol })
      .from(walletTokens)
      .where(
        and(eq(walletTokens.walletId, walletId), eq(walletTokens.chain, chain), inArray(walletTokens.token, blank)),
      );
    // `held` comes last, so it wins over the cache.
    const symbols = new Map(
      [...cached, ...held].filter((row) => row.symbol !== '').map((row) => [row.token, row.symbol]),
    );
    return transfers.map((t) => (t.symbol === '' ? { ...t, symbol: symbols.get(t.token) ?? '' } : t));
  }

  /**
   * Stores history page by page, saving the cursor with each page, until the provider is caught up or the page limit.
   * Returns whether it is caught up. A page that is not done but leaves no new cursor is no progress and throws, so a
   * provider that repeats itself ends in `error` instead of queuing the wallet again forever.
   */
  async function syncHistory(
    provider: ChainProvider,
    walletId: string,
    userId: string,
    address: string,
    chain: Chain,
    startCursor: string | null,
  ): Promise<boolean> {
    let cursor = startCursor;
    for (let page = 0; page < MAX_HISTORY_PAGES; page++) {
      const result = await provider.historyPage(address, chain, cursor);
      // Checked before anything is stored, so a page with no cursor cannot wipe the saved position.
      if (!result.done && (result.cursor === null || result.cursor === cursor)) throw new ProviderError(STUCK_ERROR);
      const transfers = await withSymbols(walletId, chain, result.transfers);
      await db.transaction(async (tx) => {
        if (transfers.length > 0) {
          // Providers re-read the block or slot they stopped at, so repeats are expected.
          await tx
            .insert(walletTransfers)
            .values(transfers.map((t) => ({ ...t, walletId, userId, chain, at: new Date(t.at) })))
            .onConflictDoNothing();
        }
        await tx
          .update(walletChains)
          .set(result.done ? { cursor: result.cursor, historyDone: true } : { cursor: result.cursor })
          .where(and(eq(walletChains.walletId, walletId), eq(walletChains.chain, chain)));
      });
      if (result.done) return true;
      cursor = result.cursor;
    }
    return false;
  }

  /** Prices the chain's pending transfers at their time. One that has no price is marked missing and not asked again. */
  async function priceTransfers(walletId: string, chain: Chain) {
    for (;;) {
      const batch = await db
        .select()
        .from(walletTransfers)
        .where(
          and(
            eq(walletTransfers.walletId, walletId),
            eq(walletTransfers.chain, chain),
            eq(walletTransfers.priceStatus, 'pending'),
          ),
        )
        .orderBy(asc(walletTransfers.at))
        .limit(PRICE_BATCH);
      if (batch.length === 0) return;
      const keyOf = (t: (typeof batch)[number]) => `${priceId(chain, t.token)}@${t.at.toISOString()}`;
      const quotes = await prices.historical(
        batch.map((t) => ({ id: priceId(chain, t.token), at: t.at.toISOString() })),
      );
      await db.transaction(async (tx) => {
        for (const t of batch) {
          const price = quotes.get(keyOf(t));
          const usdMinor = price === undefined ? null : usdMinorOf(t.amountRaw, t.decimals, price);
          await tx
            .update(walletTransfers)
            .set(usdMinor === null ? { priceStatus: 'missing' } : { priceStatus: 'priced', usdMinor })
            .where(eq(walletTransfers.id, t.id));
        }
      });
    }
  }

  /** Returns whether a chain stopped at the page limit with history left, so the wallet needs another run. */
  async function syncWallet(walletId: string): Promise<boolean> {
    const [wallet] = await db
      .select({ userId: wallets.userId, family: wallets.family, address: wallets.address, archived: accounts.archived })
      .from(wallets)
      .innerJoin(accounts, eq(accounts.id, wallets.accountId))
      .where(eq(wallets.accountId, walletId));
    if (!wallet) return false;
    // A wallet archived while it waited is not synced, and its `queued` chains rest as `ok`; everything else stays, so
    // an archived wallet never keeps the web polling for a sync that will not come.
    if (wallet.archived) {
      await db
        .update(walletChains)
        .set({ status: 'ok' })
        .where(and(eq(walletChains.walletId, walletId), eq(walletChains.status, 'queued')));
      return false;
    }
    const provider = wallet.family === 'solana' ? providers.solana : providers.evm;
    const rows = (await db.select().from(walletChains).where(eq(walletChains.walletId, walletId))).sort(
      (a, b) => CHAINS.indexOf(a.chain) - CHAINS.indexOf(b.chain),
    );
    let more = false;
    for (const { chain, cursor } of rows) {
      await setChain(walletId, chain, { status: 'syncing' });
      try {
        await syncHoldings(provider, walletId, wallet.userId, wallet.address, chain);
        const caughtUp = await syncHistory(provider, walletId, wallet.userId, wallet.address, chain, cursor);
        await priceTransfers(walletId, chain);
        // A chain with history left waits for its next turn as `queued`, not `ok`.
        await setChain(walletId, chain, { status: caughtUp ? 'ok' : 'queued', lastSyncedAt: clock.now(), error: null });
        if (!caughtUp) more = true;
      } catch (error) {
        const message = messageOf(error);
        if (message === GENERIC_ERROR) log(`[sync] wallet ${walletId} ${chain} sync failed`, error);
        await setChain(walletId, chain, { status: 'error', error: message });
      }
    }
    return more;
  }

  // Wallets wait here, and stay in `known` until their run is over.
  const waiting: string[] = [];
  const known = new Set<string>();
  const loading = new Set<Promise<void>>();
  let draining = false;
  let drain: Promise<void> = Promise.resolve();

  async function work() {
    try {
      for (let walletId = waiting.shift(); walletId !== undefined; walletId = waiting.shift()) {
        let more = false;
        try {
          more = await syncWallet(walletId);
        } catch (error) {
          log('[sync] wallet sync failed', error);
        } finally {
          known.delete(walletId);
        }
        // Back of the queue, so the wallets that wait take their turn first.
        if (more) enqueue(walletId);
      }
    } finally {
      draining = false;
    }
  }

  function enqueue(walletId: string) {
    if (known.has(walletId)) return;
    known.add(walletId);
    waiting.push(walletId);
    if (draining) return;
    draining = true;
    drain = work();
  }

  function enqueueAll() {
    const load: Promise<void> = db
      .select({ id: wallets.accountId })
      .from(wallets)
      .innerJoin(accounts, eq(accounts.id, wallets.accountId))
      .where(eq(accounts.archived, false))
      .then((rows) => rows.forEach(({ id }) => enqueue(id)))
      .catch((error) => log('[sync] could not list the wallets to sync', error))
      .finally(() => loading.delete(load));
    loading.add(load);
  }

  async function idle() {
    while (draining || loading.size > 0) await Promise.all([drain, ...loading]);
  }

  return { enqueue, enqueueAll, idle };
}
