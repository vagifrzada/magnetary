import type { Db } from '../../db/client';
import { withTimeout } from '../../fetch';
import type { ModuleDeps } from '../types';
import { cryptoConfig } from './config';
import { createEvmProvider } from './evm';
import { createLimiter } from './http';
import { createPriceClient, createSolanaSymbols, type PriceClient } from './prices';
import { createSolanaProvider } from './solana';
import { createSyncQueue, type SyncQueue } from './sync';

/** The timeout keeps a hung provider from stalling the sync queue, which runs one wallet at a time. */
const PROVIDER_FETCH_TIMEOUT_MS = 30_000;

export type SyncQueueLike = Pick<SyncQueue, 'enqueue' | 'enqueueAll'>;

export type CryptoRuntime = { queue: SyncQueueLike; prices: PriceClient };

const runtimes = new WeakMap<Db, CryptoRuntime>();

/**
 * The module's price client and sync queue, built from its env keys the first time they are asked for and shared by
 * everything that runs on the same database: the router, the jobs and the boot hook. The limiter intervals stay well
 * under the providers' free tiers.
 */
export function cryptoRuntime(deps: ModuleDeps): CryptoRuntime {
  const known = runtimes.get(deps.db);
  if (known) return known;
  const { db, clock } = deps;
  const config = cryptoConfig(deps.env);
  const fetchImpl = withTimeout(deps.fetchImpl, PROVIDER_FETCH_TIMEOUT_MS);
  const llamaLimiter = createLimiter(300);
  const prices = createPriceClient(fetchImpl, config.llamaUrl, llamaLimiter);
  const queue = createSyncQueue({
    db,
    clock,
    prices,
    providers: {
      solana: createSolanaProvider({
        fetchImpl,
        rpcUrl: config.alchemyUrlTemplate.replace('{slug}', 'solana-mainnet'),
        apiKey: config.alchemyApiKey,
        rpcLimiter: createLimiter(150),
        symbols: createSolanaSymbols(fetchImpl, config.llamaUrl, llamaLimiter),
      }),
      evm: createEvmProvider({
        fetchImpl,
        urlTemplate: config.alchemyUrlTemplate,
        apiKey: config.alchemyApiKey,
        db,
        transfersLimiter: createLimiter(450),
        rpcLimiter: createLimiter(100),
      }),
    },
  });
  const runtime = { queue, prices };
  runtimes.set(db, runtime);
  return runtime;
}
