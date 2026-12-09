import { readFileSync } from 'node:fs';
import { CURRENCIES } from '@board/shared';
import { systemClock } from '../src/clock';
import { createDb, runMigrations } from '../src/db/client';
import { fxRates } from '../src/db/schema';
import { seedDefaults } from '../src/db/seed';
import { parseCbarXml } from '../src/fx/cbar';
import { ensureDatabase, testDatabaseUrl } from '../test/global-setup';
import { resetDb } from '../test/helpers';

// `npm run e2e:reset -w server`: empties the database named by TEST_DATABASE_URL (a database whose name
// starts with board_test, on localhost), creating and migrating it first if needed, seeds the defaults and
// stores the CBAR fixture rates under today's date, so the end-to-end run starts from the same state every
// time and needs no internet.

const url = testDatabaseUrl();
const { hostname, pathname } = new URL(url);
const name = decodeURIComponent(pathname.slice(1));
const refuse = (reason: string) => {
  console.error(
    `Refusing to reset "${name}" on ${hostname}: e2e-reset empties every table, so it only runs on a database whose name starts with board_test on localhost or 127.0.0.1 (${reason}). Point TEST_DATABASE_URL (E2E_DATABASE_URL for npm run e2e) at one.`,
  );
  process.exit(1);
};
if (!name.startsWith('board_test')) refuse('the name does not start with board_test');
if (hostname !== 'localhost' && hostname !== '127.0.0.1') refuse('the host is somewhere else');

const fixture = new URL('../test/fixtures/cbar-2026-12-04.xml', import.meta.url);
const { rates } = parseCbarXml(readFileSync(fixture, 'utf8'));
const today = systemClock(process.env.APP_TZ || 'Asia/Baku').today();

await ensureDatabase(url);
const { db, pool } = createDb(url);
try {
  await runMigrations(db);
  await resetDb(db);
  await seedDefaults(db);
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
