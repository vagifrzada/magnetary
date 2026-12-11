import type { ModuleDeps, ServerModule } from '../types';
import { cryptoJobs } from './jobs';
import type { PriceClient } from './prices';
import { cryptoRouter } from './routes';
import { cryptoRuntime, type CryptoRuntime, type SyncQueueLike } from './runtime';
import { requeueInterruptedSyncs } from './sync';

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
    router: (deps) => cryptoRouter(deps, runtimeOf(deps).queue),
    // A crash can leave a chain in `syncing`, and with BOARD_JOBS=off nothing else would reset it.
    onBoot: async ({ db }) => requeueInterruptedSyncs(db),
    jobs: cryptoJobs(runtimeOf),
  };
}

export const cryptoModule = createCryptoModule();
