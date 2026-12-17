import { Client } from 'pg';
import { loadEnv } from '../src/config';
import { createDb, runMigrations } from '../src/db/client';
import { assertTestDatabase } from './db-guard';

const DEFAULT_TEST_DATABASE_URL = 'postgres://magnetary:magnetary@localhost:5433/magnetary_test';

export function testDatabaseUrl(): string {
  loadEnv();
  return process.env.TEST_DATABASE_URL || DEFAULT_TEST_DATABASE_URL;
}

/** Creates the database named in `url` when it does not exist yet. */
export async function ensureDatabase(url: string): Promise<void> {
  const name = decodeURIComponent(new URL(url).pathname.slice(1));
  const maintenance = new URL(url);
  maintenance.pathname = '/postgres';
  const client = new Client({ connectionString: maintenance.toString() });
  await client.connect();
  try {
    const found = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (found.rowCount === 0) {
      await client.query(`create database "${name.replaceAll('"', '""')}"`);
    }
  } catch (error) {
    // Another run may have created it between the check and the create.
    if ((error as { code?: string }).code !== '42P04') throw error;
  } finally {
    await client.end();
  }
}

/** Any fixed number: the advisory lock one server test run holds on the test database while it runs. */
const TEST_RUN_LOCK = 7_243_100_001;

/**
 * Holds the test database for this run until the returned release is called. Every file empties and refills the same
 * tables, so a second run at the same time (another terminal, a background run) corrupts both: it waits here instead.
 * The lock lives on its own connection, so a killed run frees it when that connection drops.
 */
export async function lockTestDatabase(url: string): Promise<() => Promise<void>> {
  const client = new Client({ connectionString: url });
  await client.connect();
  const { rows } = await client.query<{ locked: boolean }>('select pg_try_advisory_lock($1) as locked', [
    TEST_RUN_LOCK,
  ]);
  if (!rows[0]?.locked) {
    console.log('Another server test run is using the test database; waiting for it to finish…');
    await client.query('select pg_advisory_lock($1)', [TEST_RUN_LOCK]);
  }
  return async () => {
    await client.query('select pg_advisory_unlock($1)', [TEST_RUN_LOCK]);
    await client.end();
  };
}

export default async function setup(): Promise<() => Promise<void>> {
  const url = testDatabaseUrl();
  assertTestDatabase(url);
  await ensureDatabase(url);
  const release = await lockTestDatabase(url);
  const { db, pool } = createDb(url);
  try {
    await runMigrations(db);
  } catch (error) {
    await release();
    throw error;
  } finally {
    await pool.end();
  }
  return release;
}
