import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { systemClock } from './clock';
import { loadConfig } from './config';
import { createDb, runMigrations } from './db/client';
import { startModuleJobs } from './jobs';
import { serverModules } from './modules';
import { bootModules, moduleDepsOf, seedModules } from './modules/runtime';

const config = loadConfig();
if (!config.passwordHash) {
  throw new Error(
    "MAGNETARY_PASSWORD_HASH is not set. Run npm run hash-password -w server -- '<password>' and put the hash in .env.",
  );
}

const { db } = createDb(config.databaseUrl);
// server/drizzle, from both src/index.ts and the bundled dist/index.js.
await runMigrations(db, fileURLToPath(new URL('../drizzle', import.meta.url)));

const deps = {
  db,
  clock: systemClock(config.appTz),
  passwordHash: config.passwordHash,
  secureCookies: config.secureCookies,
  fetchImpl: fetch,
  env: process.env,
};
const app = createApp(deps);

const moduleDeps = moduleDepsOf(deps, serverModules);
await seedModules(moduleDeps);
await bootModules(moduleDeps, { jobsEnabled: config.jobsEnabled });

// MAGNETARY_JOBS=off skips every module's scheduled jobs, so the end-to-end run never calls out to the internet on its own.
// A wallet added or refreshed by hand is still synced.
if (!config.jobsEnabled) {
  console.log('Jobs are off (MAGNETARY_JOBS=off): no scheduled jobs run.');
} else {
  // Not awaited: the first rates fetch may take a while and must not delay listening. Job failures are logged inside;
  // a rejection means the schedules could not be registered, and a server that never runs its jobs should not stay up.
  startModuleJobs(moduleDeps, { timezone: config.appTz }).catch((error: unknown) => {
    console.error('jobs: failed to start', error);
    process.exit(1);
  });
}

app.listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Magnetary API listening on http://localhost:${config.port}`);
});
