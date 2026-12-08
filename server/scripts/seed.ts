import { loadConfig } from '../src/config';
import { createDb } from '../src/db/client';
import { seedDefaults } from '../src/db/seed';

// `npm run seed -w server`: seeds the database named by DATABASE_URL.
const { db, pool } = createDb(loadConfig().databaseUrl);
try {
  await seedDefaults(db);
  console.log('Default categories seeded.');
} finally {
  await pool.end();
}
