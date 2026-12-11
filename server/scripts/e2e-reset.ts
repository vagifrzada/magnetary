import { readFileSync } from 'node:fs';
import { CURRENCIES } from '@board/shared';
import { seedDefaultBills } from '../src/bills/seed';
import { systemClock } from '../src/clock';
import { createDb, runMigrations } from '../src/db/client';
import { fxRates } from '../src/db/schema';
import { serverModules } from '../src/modules';
import { parseCbarXml } from '../src/modules/money/fx/cbar';
import { moduleDepsOf, seedModules } from '../src/modules/runtime';
import { testDatabaseRefusal } from '../test/db-guard';
import { ensureDatabase, testDatabaseUrl } from '../test/global-setup';
import { resetDb } from '../test/helpers';

// `npm run e2e:reset -w server`: empties the database named by TEST_DATABASE_URL (a database whose name
// starts with board_test, on localhost), creating and migrating it first if needed, seeds the defaults and
// stores the CBAR fixture rates under today's date, so the end-to-end run starts from the same state every
// time and needs no internet.

const url = testDatabaseUrl();
const refusal = testDatabaseRefusal(url);
if (refusal) {
  console.error(refusal);
  process.exit(1);
}
const name = decodeURIComponent(new URL(url).pathname.slice(1));

const fixture = new URL('../test/fixtures/cbar-2026-12-04.xml', import.meta.url);
const { rates } = parseCbarXml(readFileSync(fixture, 'utf8'));
const clock = systemClock(process.env.APP_TZ || 'Asia/Baku');
const today = clock.today();

await ensureDatabase(url);
const { db, pool } = createDb(url);
try {
  await runMigrations(db);
  await resetDb(db);
  await seedModules(moduleDepsOf({ db, clock, fetchImpl: fetch, env: process.env }, serverModules));
  await seedDefaultBills(db);
  await db.insert(fxRates).values(
    CURRENCIES.flatMap((code) => {
      const aznPerUnit = rates[code];
      return aznPerUnit === undefined ? [] : [{ date: today, code, aznPerUnit }];
    }),
  );
  console.log(`Reset ${name}: defaults seeded, fixture rates stored for ${today}.`);
} finally {
  await pool.end();
}
