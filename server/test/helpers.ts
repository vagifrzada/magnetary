import { getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import type { Express } from 'express';
import type { Pool } from 'pg';
import request from 'supertest';
import type { UserRole } from '@magnetary/shared';
import type { AppDeps } from '../src/app';
import { hashPassword } from '../src/auth/password';
import { createUser, userByEmail, type UserRow } from '../src/auth/users';
import { fixedClock } from '../src/clock';
import { createDb, type Db } from '../src/db/client';
import * as schema from '../src/db/schema';
import { serverModules } from '../src/modules';
import { createCryptoModule } from '../src/modules/crypto';
import { moduleDepsOf, seedModules, seedNewUser } from '../src/modules/runtime';
import { userScope, type Scope } from '../src/modules/scope';
import type { ServerModule } from '../src/modules/types';
import { assertTestDatabase } from './db-guard';
import { testDatabaseUrl } from './global-setup';

export const TEST_PASSWORD = 'test-pass';
export const TEST_EMAIL = 'owner@test.local';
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
  return {
    db: sharedDb().db,
    clock: fixedClock(TEST_TODAY),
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

/**
 * A user with TEST_PASSWORD (bcrypt cost 4) and every module's per-user defaults (categories). The first one,
 * TEST_EMAIL, is the admin.
 */
export async function testUser(
  db: Db,
  input: { email?: string; name?: string; role?: UserRole; clock?: AppDeps['clock']; seed?: boolean } = {},
): Promise<UserRow> {
  passwordHash ??= hashPassword(TEST_PASSWORD, 4);
  const email = input.email ?? TEST_EMAIL;
  const user = await createUser(db, {
    email,
    name: input.name ?? (email === TEST_EMAIL ? 'Owner' : email.split('@')[0]!),
    passwordHash: await passwordHash,
    role: input.role ?? (email === TEST_EMAIL ? 'admin' : 'member'),
  });
  if (input.seed !== false)
    await seedDefaults(userScope(await testDeps(input.clock ? { clock: input.clock } : {}), user.id));
  return user;
}

/** Every module's per-user defaults (the categories, Unrecorded) for a user made with `seed: false`. */
export async function seedDefaults(scope: Scope): Promise<void> {
  await seedNewUser(
    moduleDepsOf({ ...(await testDeps()), db: scope.db as Db, clock: scope.clock }, serverModules),
    scope,
  );
}

/**
 * The scope of the user with `email` (TEST_EMAIL, the admin, by default), created with its defaults when it doesn't
 * exist yet. Safe to call after every resetDb. Pass the test's clock when it moves.
 */
export async function testScope(email = TEST_EMAIL, clock?: AppDeps['clock']): Promise<Scope> {
  const deps = await testDeps(clock ? { clock } : {});
  const user = (await userByEmail(deps.db, email)) ?? (await testUser(deps.db, { email, clock: deps.clock }));
  return userScope(deps, user.id);
}

/** What a fresh install holds: every module's shared defaults, then the test owner with its defaults. */
export async function seedAll(): Promise<void> {
  const deps = await testDeps();
  await seedModules(moduleDepsOf(deps, serverModules));
  await testScope();
}

const tableNames = Object.values<unknown>(schema)
  .filter((value): value is PgTable => is(value, PgTable))
  .map((table) => `"${getTableName(table)}"`);

/** Empties every table, but only in a local magnetary_test database (see db-guard.ts). */
export async function resetDb(db: Db): Promise<void> {
  assertTestDatabase(String((db as Db & { $client: Pool }).$client.options.connectionString));
  await db.execute(sql.raw(`truncate table ${tableNames.join(', ')} restart identity cascade`));
}

/**
 * A supertest agent logged in as `email` (TEST_EMAIL by default) with TEST_PASSWORD, keeping the session cookie. The
 * user is created with its defaults when it doesn't exist yet.
 */
export async function loggedInAgent(app: Express, email = TEST_EMAIL): Promise<ReturnType<typeof request.agent>> {
  await testScope(email);
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD });
  if (res.status !== 204) throw new Error(`Test login failed with ${res.status}: ${JSON.stringify(res.body)}`);
  return agent;
}
