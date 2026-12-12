import { getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import type { Express } from 'express';
import type { Pool } from 'pg';
import request from 'supertest';
import type { AppDeps } from '../src/app';
import { hashPassword } from '../src/auth/password';
import { fixedClock } from '../src/clock';
import { createDb, type Db } from '../src/db/client';
import * as schema from '../src/db/schema';
import { serverModules } from '../src/modules';
import { createCryptoModule } from '../src/modules/crypto';
import { moduleDepsOf, seedModules } from '../src/modules/runtime';
import type { ServerModule } from '../src/modules/types';
import { assertTestDatabase } from './db-guard';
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
  passwordHash ??= hashPassword(TEST_PASSWORD, 4);
  return {
    db: sharedDb().db,
    clock: fixedClock(TEST_TODAY),
    passwordHash: await passwordHash,
    secureCookies: false,
    fetchImpl: noFetch,
    env: {},
    ...overrides,
  };
}

const inertQueue = { enqueue: () => {}, enqueueAll: () => {} };
const inertPrices = {
  current: async () => new Map<string, number>(),
  historical: async () => new Map<string, number>(),
};

/**
 * The real registry, with the crypto module's queue and price client swapped for ones that do nothing, so no test
 * starts a real sync. A test that wants to see the queue passes its own; the half it leaves out stays inert.
 */
export function testModules(
  overrides: { crypto?: Parameters<typeof createCryptoModule>[0] } = {},
): readonly ServerModule[] {
  const crypto = createCryptoModule({ queue: inertQueue, prices: inertPrices, ...overrides.crypto });
  return serverModules.map((module) => (module.id === crypto.id ? crypto : module));
}

/** What a fresh install holds: every module's defaults, in registry order. */
export async function seedAll(): Promise<void> {
  const deps = await testDeps();
  await seedModules(moduleDepsOf(deps, serverModules));
}

const tableNames = Object.values<unknown>(schema)
  .filter((value): value is PgTable => is(value, PgTable))
  .map((table) => `"${getTableName(table)}"`);

/** Empties every table, but only in a local magnetary_test database (see db-guard.ts). */
export async function resetDb(db: Db): Promise<void> {
  assertTestDatabase(String((db as Db & { $client: Pool }).$client.options.connectionString));
  await db.execute(sql.raw(`truncate table ${tableNames.join(', ')} restart identity cascade`));
}

/** A supertest agent that has logged in with TEST_PASSWORD and keeps the session cookie. */
export async function loggedInAgent(app: Express): Promise<ReturnType<typeof request.agent>> {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ password: TEST_PASSWORD });
  if (res.status !== 204) throw new Error(`Test login failed with ${res.status}: ${JSON.stringify(res.body)}`);
  return agent;
}
