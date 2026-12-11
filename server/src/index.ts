import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { seedDefaultBills } from './bills/seed';
import { systemClock } from './clock';
import { loadConfig } from './config';
import { createEvmProvider } from './crypto/evm';
import { createLimiter } from './crypto/http';
import { createPriceClient } from './crypto/prices';
import { createSolanaProvider } from './crypto/solana';
import { createSyncQueue, requeueInterruptedSyncs } from './crypto/sync';
import { createDb, runMigrations } from './db/client';
import { startJobs, startModuleJobs, withTimeout } from './jobs';
import { serverModules } from './modules';
import { bootModules, moduleDepsOf, seedModules } from './modules/runtime';

const CRYPTO_FETCH_TIMEOUT_MS = 30_000;

const config = loadConfig();
if (!config.passwordHash) {
  throw new Error('BOARD_PASSWORD_HASH is not set. Run npm run hash-password -w server -- \'<password>\' and put the hash in .env.');
}

const { db } = createDb(config.databaseUrl);
// server/drizzle, from both src/index.ts and the bundled dist/index.js.
await runMigrations(db, fileURLToPath(new URL('../drizzle', import.meta.url)));

// A crash can leave a chain in `syncing`, and with BOARD_JOBS=off nothing else would reset it.
await requeueInterruptedSyncs(db);

// The timeout keeps a hung provider from stalling the sync queue, which runs one wallet at a time. The limiter intervals
// stay well under the providers' free tiers.
const cryptoFetch = withTimeout(fetch, CRYPTO_FETCH_TIMEOUT_MS);
const clock = systemClock(config.appTz);
const prices = createPriceClient(cryptoFetch, config.llamaUrl, createLimiter(300));
const syncQueue = createSyncQueue({
  db,
  clock,
  prices,
  providers: {
    solana: createSolanaProvider({
      fetchImpl: cryptoFetch,
      rpcUrl: config.heliusRpcUrl,
      apiKey: config.heliusApiKey,
      dasLimiter: createLimiter(600),
      rpcLimiter: createLimiter(150),
    }),
    evm: createEvmProvider({
      fetchImpl: cryptoFetch,
      urlTemplate: config.alchemyUrlTemplate,
      apiKey: config.alchemyApiKey,
      db,
      transfersLimiter: createLimiter(450),
      rpcLimiter: createLimiter(100),
    }),
  },
});

const deps = {
  db,
  clock,
  passwordHash: config.passwordHash,
  secureCookies: config.secureCookies,
  fetchImpl: fetch,
  env: process.env,
  enqueueSync: syncQueue.enqueue,
};
const app = createApp(deps);

const moduleDeps = moduleDepsOf(deps, serverModules);
await seedModules(moduleDeps);
await seedDefaultBills(db);
await bootModules(moduleDeps, { jobsEnabled: config.jobsEnabled });

// BOARD_JOBS=off skips the rates sync, the net worth snapshots and the scheduled wallet sync and price refresh, so the
// end-to-end run never calls out to the internet on its own. A wallet added or refreshed by hand is still synced.
if (!config.jobsEnabled) {
  console.log('Jobs are off (BOARD_JOBS=off): no rates sync, net worth snapshots, wallet sync or price refresh.');
} else {
  // Not awaited: the first rates fetch may take a while and must not delay listening. Job failures are logged inside;
  // a rejection means the schedules could not be registered, and a server that never runs its jobs should not stay up.
  const failedToStart = (error: unknown) => {
    console.error('jobs: failed to start', error);
    process.exit(1);
  };
  startJobs(deps, undefined, { timezone: config.appTz, crypto: { queue: syncQueue, prices } }).catch(failedToStart);
  startModuleJobs(moduleDeps, { timezone: config.appTz }).catch(failedToStart);
}

app.listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Board API listening on http://localhost:${config.port}`);
});
