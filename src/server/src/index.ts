import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { bootstrapOwner } from './auth/users';
import { systemClock } from './clock';
import { loadConfig } from './config';
import { createDb, runMigrations } from './db/client';
import { startModuleJobs } from './jobs';
import { createLlm } from './llm';
import { serverModules } from './modules';
import { bootModules, moduleDepsOf, seedAllUsers, seedModules } from './modules/runtime';

const config = loadConfig();

const { db } = createDb(config.databaseUrl);
// server/drizzle, from both src/index.ts and the bundled dist/index.js.
await runMigrations(db, fileURLToPath(new URL('../drizzle', import.meta.url)));
await bootstrapOwner(db, { email: config.ownerEmail, name: config.ownerName, passwordHash: config.passwordHash });

const deps = {
  db,
  clock: systemClock(config.appTz),
  secureCookies: config.secureCookies,
  fetchImpl: fetch,
  env: process.env,
  // Throws on a bad LLM_* value, so a typo stops the server here instead of failing on first use.
  llm: createLlm(process.env, fetch),
};
const app = createApp(deps);

const moduleDeps = moduleDepsOf(deps, serverModules);
await seedModules(moduleDeps);
await seedAllUsers(moduleDeps);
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
