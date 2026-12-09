import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { systemClock } from './clock';
import { loadConfig } from './config';
import { createDb, runMigrations } from './db/client';
import { seedDefaults } from './db/seed';
import { startJobs } from './jobs';

const config = loadConfig();
if (!config.passwordHash) {
  throw new Error('BOARD_PASSWORD_HASH is not set. Run npm run hash-password -w server -- \'<password>\' and put the hash in .env.');
}

const { db } = createDb(config.databaseUrl);
// server/drizzle, from both src/index.ts and the bundled dist/index.js.
await runMigrations(db, fileURLToPath(new URL('../drizzle', import.meta.url)));

await seedDefaults(db);

const deps = {
  db,
  clock: systemClock(config.appTz),
  passwordHash: config.passwordHash,
  secureCookies: config.secureCookies,
  fetchImpl: fetch,
};
const app = createApp(deps);

// BOARD_JOBS=off skips the rates sync and the net worth snapshots, so the end-to-end run never calls out to the internet.
if (process.env.BOARD_JOBS === 'off') {
  console.log('Jobs are off (BOARD_JOBS=off): no rates sync or net worth snapshots.');
} else {
  // Not awaited: the first rates fetch may take a while and must not delay listening. Job failures are logged inside;
  // a rejection means the schedules could not be registered, and a server that never runs its jobs should not stay up.
  startJobs(deps, undefined, { timezone: config.appTz }).catch((error) => {
    console.error('jobs: failed to start', error);
    process.exit(1);
  });
}

app.listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Board API listening on http://localhost:${config.port}`);
});
