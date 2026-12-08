import { loadConfig } from '../config';
import { createDb, runMigrations } from './client';

const { databaseUrl } = loadConfig();
const { db, pool } = createDb(databaseUrl);
try {
  await runMigrations(db);
  console.log('Migrations applied.');
} finally {
  await pool.end();
}
