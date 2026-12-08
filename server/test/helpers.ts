import bcrypt from 'bcryptjs';
import { getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import type { AppDeps } from '../src/app';
import { fixedClock } from '../src/clock';
import { createDb, type Db } from '../src/db/client';
import * as schema from '../src/db/schema';
import { testDatabaseUrl } from './global-setup';

export const TEST_PASSWORD = 'test-pass';
export const TEST_TODAY = '2026-12-08';

let testDb: ReturnType<typeof createDb> | undefined;
let passwordHash: Promise<string> | undefined;

function sharedDb(): ReturnType<typeof createDb> {
  testDb ??= createDb(testDatabaseUrl());
  return testDb;
}

export async function closeTestDb(): Promise<void> {
  const current = testDb;
  testDb = undefined;
  await current?.pool.end();
}

const noFetch: typeof fetch = async (input) => {
  throw new Error(`Unexpected fetch in a test: ${String(input)}`);
};

export async function testDeps(overrides: Partial<AppDeps> = {}): Promise<AppDeps> {
  passwordHash ??= bcrypt.hash(TEST_PASSWORD, 4);
  return {
    db: sharedDb().db,
    clock: fixedClock(TEST_TODAY),
    passwordHash: await passwordHash,
    secureCookies: false,
    fetchImpl: noFetch,
    ...overrides,
  };
}

const tableNames = Object.values<unknown>(schema)
  .filter((value): value is PgTable => is(value, PgTable))
  .map((table) => `"${getTableName(table)}"`);

export async function resetDb(db: Db): Promise<void> {
  await db.execute(sql.raw(`truncate table ${tableNames.join(', ')} restart identity cascade`));
}
