import {
  DISPLAY_CURRENCIES,
  EVM_CHAINS,
  SECRET_MESSAGE,
  TokenModePut,
  WalletCreate,
  WalletPatch,
  containsSecret,
  type Chain,
  type DisplayCurrency,
  type WalletsView,
} from '@magnetary/shared';
import { and, eq, ne } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { HttpError, isUniqueViolation } from '../../errors';
import { deleteAccountRow, loadRateBook } from '../money/public';
import { accounts } from '../money/schema';
import { mine, scopeOf, type Scope } from '../scope';
import type { ModuleDeps } from '../types';
import { walletInsights } from './insights';
import type { PriceClient } from './prices';
import type { SyncQueueLike } from './runtime';
import { tokenModes, walletChains, wallets } from './schema';
import { cryptoTotalMinor, walletDetail, walletViews } from './service';

const IdParam = z.uuid();
const CurrencyQuery = z.object({ currency: z.enum(DISPLAY_CURRENCIES).default('USD') });

/**
 * Refuses a body that has a private key or seed phrase in the address or the label. It runs before the schema, so a
 * secret is refused whatever else is wrong with the body, and it is never echoed back or logged.
 */
function refuseSecrets(body: unknown) {
  const { address, label } = (body ?? {}) as { address?: unknown; label?: unknown };
  for (const text of [address, label])
    if (typeof text === 'string' && containsSecret(text)) throw new HttpError(400, 'looks_like_secret', SECRET_MESSAGE);
}

/**
 * Mounted at /api/crypto; owns /wallets and /token-modes. A new or refreshed wallet is handed to `queue`; `prices`
 * looks up the daily prices a wallet's worth over time needs.
 */
export function cryptoRouter(deps: ModuleDeps, queue: Pick<SyncQueueLike, 'enqueue'>, prices: PriceClient): Router {
  const router = Router();

  /** One wallet's view with its money in `currency`. */
  async function viewOf(scope: Scope, id: string, currency: DisplayCurrency) {
    return (await walletDetail(scope, id, await loadRateBook(scope.db), currency, scope.clock.today())).wallet;
  }

  /** What Refresh and Unarchive do: every chain that is not already syncing waits for its turn, and the wallet is queued. */
  async function queueSync(scope: Scope, id: string) {
    await scope.db
      .update(walletChains)
      .set({ status: 'queued' })
      .where(and(eq(walletChains.walletId, id), mine(walletChains, scope), ne(walletChains.status, 'syncing')));
    queue.enqueue(id);
  }

  router.get('/wallets', async (req, res) => {
    const scope = scopeOf(req, deps);
    const { currency } = CurrencyQuery.parse(req.query);
    const rates = await loadRateBook(scope.db);
    const today = scope.clock.today();
    const view: WalletsView = {
      wallets: await walletViews(scope, rates, currency, today, { includeArchived: true }),
      totalMinor: await cryptoTotalMinor(scope, rates, currency, today),
    };
    res.json(view);
  });

  router.post('/wallets', async (req, res) => {
    const scope = scopeOf(req, deps);
    refuseSecrets(req.body);
    const body = WalletCreate.parse(req.body);
    const { currency } = CurrencyQuery.parse(req.query);
    const chains: readonly Chain[] = body.family === 'solana' ? ['solana'] : EVM_CHAINS;

    let id: string;
    try {
      id = await scope.db.transaction(async (tx) => {
        const [account] = await tx
          .insert(accounts)
          .values({
            userId: scope.userId,
            name: body.label,
            type: 'wallet',
            currency: 'USD',
            openingBalanceMinor: 0,
            openedOn: scope.clock.today(),
          })
          .returning({ id: accounts.id });
        await tx
          .insert(wallets)
          .values({ accountId: account!.id, userId: scope.userId, family: body.family, address: body.address });
        await tx
          .insert(walletChains)
          .values(chains.map((chain) => ({ walletId: account!.id, userId: scope.userId, chain })));
        return account!.id;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new HttpError(409, 'wallet_exists', 'That wallet is already added.');
      throw error;
    }
    queue.enqueue(id);
    res.status(201).json(await viewOf(scope, id, currency));
  });

  router.get('/wallets/:id', async (req, res) => {
    const scope = scopeOf(req, deps);
    const { currency } = CurrencyQuery.parse(req.query);
    res.json(
      await walletDetail(
        scope,
        IdParam.parse(req.params.id),
        await loadRateBook(scope.db),
        currency,
        scope.clock.today(),
      ),
    );
  });

  router.get('/wallets/:id/insights', async (req, res) => {
    const scope = scopeOf(req, deps);
    const id = IdParam.parse(req.params.id);
    const { currency } = CurrencyQuery.parse(req.query);
    res.json(await walletInsights(scope, prices, id, await loadRateBook(scope.db), currency));
  });

  // A wallet is renamed and archived here, never through /api/money/accounts, so the account name and the label stay equal.
  router.patch('/wallets/:id', async (req, res) => {
    const scope = scopeOf(req, deps);
    const id = IdParam.parse(req.params.id);
    refuseSecrets(req.body);
    const body = WalletPatch.parse(req.body);
    const { currency } = CurrencyQuery.parse(req.query);
    const [wallet] = await scope.db
      .select({ archived: accounts.archived })
      .from(wallets)
      .innerJoin(accounts, eq(accounts.id, wallets.accountId))
      .where(and(eq(wallets.accountId, id), mine(wallets, scope)));
    if (!wallet) throw new HttpError(404, 'not_found');
    const changes: Partial<typeof accounts.$inferInsert> = {};
    if (body.label !== undefined) changes.name = body.label;
    if (body.archived !== undefined) changes.archived = body.archived;
    if (Object.keys(changes).length > 0) {
      await scope.db
        .update(accounts)
        .set(changes)
        .where(and(eq(accounts.id, id), mine(accounts, scope)));
    }
    // A wallet that comes back syncs again, as if it had been refreshed.
    if (wallet.archived && body.archived === false) await queueSync(scope, id);
    res.json(await viewOf(scope, id, currency));
  });

  /**
   * Deletes a wallet: its chains, tokens and transfers, its account row and any income recorded against it. A sync
   * still running for it finds no wallet and its writes fail harmlessly.
   */
  router.delete('/wallets/:id', async (req, res) => {
    const scope = scopeOf(req, deps);
    const id = IdParam.parse(req.params.id);
    await scope.db.transaction(async (tx) => {
      const [account] = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, id), mine(accounts, scope), eq(accounts.type, 'wallet')))
        .for('update');
      if (!account) throw new HttpError(404, 'not_found');
      await tx.delete(wallets).where(and(eq(wallets.accountId, id), mine(wallets, scope)));
      await deleteAccountRow({ ...scope, db: tx }, account);
    });
    res.status(204).end();
  });

  /** Refreshes every wallet that is not archived at once, as each one's Refresh would, and answers the new list. */
  router.post('/wallets/refresh', async (req, res) => {
    const scope = scopeOf(req, deps);
    const { currency } = CurrencyQuery.parse(req.query);
    const active = await scope.db
      .select({ id: wallets.accountId })
      .from(wallets)
      .innerJoin(accounts, eq(accounts.id, wallets.accountId))
      .where(and(mine(wallets, scope), eq(accounts.archived, false)));
    for (const { id } of active) await queueSync(scope, id);
    const rates = await loadRateBook(scope.db);
    const today = scope.clock.today();
    const view: WalletsView = {
      wallets: await walletViews(scope, rates, currency, today, { includeArchived: true }),
      totalMinor: await cryptoTotalMinor(scope, rates, currency, today),
    };
    res.status(202).json(view);
  });

  router.post('/wallets/:id/refresh', async (req, res) => {
    const scope = scopeOf(req, deps);
    const id = IdParam.parse(req.params.id);
    const { currency } = CurrencyQuery.parse(req.query);
    const [wallet] = await scope.db
      .select({ archived: accounts.archived })
      .from(wallets)
      .innerJoin(accounts, eq(accounts.id, wallets.accountId))
      .where(and(eq(wallets.accountId, id), mine(wallets, scope)));
    if (!wallet) throw new HttpError(404, 'not_found');
    if (wallet.archived) throw new HttpError(409, 'wallet_archived');
    await queueSync(scope, id);
    res.status(202).json(await viewOf(scope, id, currency));
  });

  router.put('/token-modes', async (req, res) => {
    const scope = scopeOf(req, deps);
    const { chain, token, mode } = TokenModePut.parse(req.body);
    if (mode === 'auto') {
      await scope.db
        .delete(tokenModes)
        .where(and(mine(tokenModes, scope), eq(tokenModes.chain, chain), eq(tokenModes.token, token)));
    } else {
      await scope.db
        .insert(tokenModes)
        .values({ userId: scope.userId, chain, token, mode })
        .onConflictDoUpdate({ target: [tokenModes.userId, tokenModes.chain, tokenModes.token], set: { mode } });
    }
    res.status(204).end();
  });

  return router;
}
