import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from 'pg';
import type { Pool } from 'pg';
import { createDb, type Db, migrationsFolder, runMigrations } from '../src/db/client';
import { assertTestDatabase } from './db-guard';
import { ensureDatabase, testDatabaseUrl } from './global-setup';

/**
 * Drops and recreates the local database named after the test database with `_migration` added (magnetary_test_migration,
 * or magnetary_test_p2_migration under another lane's TEST_DATABASE_URL), so two lanes never drop each other's database.
 * db-guard checks it first. The caller closes the pool.
 */
export async function freshTestDatabase(): Promise<{ db: Db; pool: Pool }> {
  const url = new URL(testDatabaseUrl());
  url.pathname = `/${decodeURIComponent(url.pathname.slice(1))}_migration`;
  assertTestDatabase(url.toString());
  const name = decodeURIComponent(url.pathname.slice(1));

  const maintenance = new URL(url);
  maintenance.pathname = '/postgres';
  const client = new Client({ connectionString: maintenance.toString() });
  await client.connect();
  try {
    await client.query(`drop database if exists "${name.replaceAll('"', '""')}" with (force)`);
  } finally {
    await client.end();
  }
  await ensureDatabase(url.toString());
  return createDb(url.toString());
}

/** Applies the migrations up to and including `tag` from a temporary copy of server/drizzle whose journal ends there. */
export async function migrateThrough(db: Db, tag: string): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), 'magnetary-migrations-'));
  try {
    cpSync(migrationsFolder, folder, { recursive: true });
    const journalPath = join(folder, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { tag: string }[] };
    const last = journal.entries.findIndex((entry) => entry.tag === tag);
    if (last === -1) throw new Error(`No migration is tagged ${tag}`);
    journal.entries = journal.entries.slice(0, last + 1);
    writeFileSync(journalPath, JSON.stringify(journal));
    await runMigrations(db, folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
