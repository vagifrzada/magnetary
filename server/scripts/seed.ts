import { systemClock } from '../src/clock';
import { loadConfig } from '../src/config';
import { createDb } from '../src/db/client';
import { serverModules } from '../src/modules';
import { moduleDepsOf, seedAllUsers, seedModules } from '../src/modules/runtime';

// `npm run seed -w server`: seeds the database named by DATABASE_URL.
const config = loadConfig();
const { db, pool } = createDb(config.databaseUrl);
try {
  const clock = systemClock(config.appTz);
  const deps = moduleDepsOf({ db, clock, fetchImpl: fetch, env: process.env }, serverModules);
  await seedModules(deps);
  await seedAllUsers(deps);
  console.log('Defaults seeded.');
} finally {
  await pool.end();
}
