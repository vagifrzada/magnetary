import type { Pool } from 'pg';
import { createDb, type Db } from './support/db';
import { assertTestDatabase } from './db-guard';
import { ensureDatabase, testDatabaseUrl } from './global-setup';
import { runServer } from './support/server';

/**
 * An empty database named after the worker's own with `_migration` added. Its schemas are dropped rather than the
 * database itself, which would wait for a checkpoint of the whole Postgres. The caller closes the pool.
 */
export async function freshTestDatabase(): Promise<{ db: Db; pool: Pool }> {
  const url = `${testDatabaseUrl()}_migration`;
  assertTestDatabase(url);
  await ensureDatabase(url);
  const { db, pool } = createDb(url);
  await pool.query('drop schema public cascade; drop schema if exists drizzle cascade; create schema public');
  return { db, pool };
}

/** Applies the migrations up to and including `tag`; without one, every pending migration. */
export async function migrateThrough(db: Db, tag = ''): Promise<void> {
  const url = String((db as Db & { $client: Pool }).$client.options.connectionString);
  runServer(url, ['migrate'], { MAGNETARY_TEST_MIGRATE_THROUGH: tag });
}

export const runMigrations = (db: Db): Promise<void> => migrateThrough(db);
