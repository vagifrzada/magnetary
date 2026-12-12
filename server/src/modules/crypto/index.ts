import type { ModuleDeps, ServerModule } from '../types';
import { settleChainsAtBoot } from './boot';
import { cryptoJobs } from './jobs';
import type { PriceClient } from './prices';
import { cryptoRouter } from './routes';
import { cryptoRuntime, type CryptoRuntime, type SyncQueueLike } from './runtime';
import { CRYPTO_TILE_PROVIDERS } from './tiles';

export type { SyncQueueLike };

/**
 * The crypto module. A queue or price client passed in is used instead of the one built from the env keys, which is how
 * tests keep it from starting a real sync.
 */
export function createCryptoModule(options: { queue?: SyncQueueLike; prices?: PriceClient } = {}): ServerModule {
  const runtimeOf = (deps: ModuleDeps): CryptoRuntime => {
    if (options.queue && options.prices) return { queue: options.queue, prices: options.prices };
    const built = cryptoRuntime(deps);
    return { queue: options.queue ?? built.queue, prices: options.prices ?? built.prices };
  };
  return {
    id: 'crypto',
    router: (deps) => {
      const runtime = runtimeOf(deps);
      return cryptoRouter(deps, runtime.queue, runtime.prices);
    },
    // A restart can leave chains in `queued` or `syncing`, and nothing else would settle them.
    onBoot: async ({ db }, ctx) => settleChainsAtBoot(db, ctx),
    jobs: cryptoJobs(runtimeOf),
    tiles: CRYPTO_TILE_PROVIDERS,
  };
}

export const cryptoModule = createCryptoModule();
