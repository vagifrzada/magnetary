import { seedDefaultBills } from '../src/bills/seed';
import { systemClock } from '../src/clock';
import { loadConfig } from '../src/config';
import { createDb } from '../src/db/client';
import { serverModules } from '../src/modules';
import { moduleDepsOf, seedModules } from '../src/modules/runtime';

// `npm run seed -w server`: seeds the database named by DATABASE_URL.
const config = loadConfig();
const { db, pool } = createDb(config.databaseUrl);
try {
  const clock = systemClock(config.appTz);
  await seedModules(moduleDepsOf({ db, clock, fetchImpl: fetch, env: process.env }, serverModules));
  await seedDefaultBills(db);
  console.log('Defaults seeded.');
} finally {
  await pool.end();
}
