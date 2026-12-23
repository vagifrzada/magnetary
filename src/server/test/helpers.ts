import type { UserRole } from '@magnetary/shared';
import bcrypt from 'bcryptjs';
import { and, eq, getTableName, is, sql } from 'drizzle-orm';
import { type AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { RequestListener } from 'node:http';
import type { Pool } from 'pg';
import request from 'supertest';
import { assertTestDatabase } from './db-guard';
import { testDatabaseUrl } from './global-setup';
import { type AppDeps, seedUser } from './support/app';
import { type Clock, fixedClock } from './support/clock';
import { createDb, type Db, type DbExecutor } from './support/db';
import * as schema from './support/schema';

export const TEST_PASSWORD = 'test-pass';
export const TEST_EMAIL = 'owner@test.local';
export const TEST_TODAY = '2026-12-08';

export type UserRow = typeof schema.users.$inferSelect;
/** Whose rows a test sets up or looks at. */
export type Scope = { db: DbExecutor; userId: string; clock: Clock };

let testDb: ReturnType<typeof createDb> | undefined;

export async function closeTestDb(): Promise<void> {
  const current = testDb;
  testDb = undefined;
  await current?.pool.end();
}

const noFetch: typeof fetch = async (input) => {
  throw new Error(`Unexpected fetch in a test: ${String(input)}`);
};

export async function testDeps(overrides: Partial<AppDeps> = {}): Promise<AppDeps> {
  testDb ??= createDb(testDatabaseUrl());
  return {
    db: testDb.db,
    clock: fixedClock(TEST_TODAY),
    secureCookies: false,
    fetchImpl: noFetch,
    env: {},
    ...overrides,
  };
}

/** bcrypt at its lowest cost, so a test's logins take no time. */
export const hashPassword = (password: string): Promise<string> => bcrypt.hash(password, 4);
const passwordHash = hashPassword(TEST_PASSWORD);

export async function userByEmail(db: DbExecutor, email: string): Promise<UserRow | undefined> {
  const [row] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  return row;
}

/** `user_id = <scope's user>` for a personal table. */
export const mine = (table: { userId: AnyPgColumn }, scope: Pick<Scope, 'userId'>) => eq(table.userId, scope.userId);

/**
 * A user with TEST_PASSWORD and every module's per-user defaults (categories). The first one, TEST_EMAIL, is the admin.
 */
export async function testUser(
  db: Db,
  input: { email?: string; name?: string; role?: UserRole; seed?: boolean } = {},
): Promise<UserRow> {
  const email = input.email ?? TEST_EMAIL;
  const [user] = await db
    .insert(schema.users)
    .values({
      email,
      name: input.name ?? (email === TEST_EMAIL ? 'Owner' : email.split('@')[0]!),
      passwordHash: await passwordHash,
      role: input.role ?? (email === TEST_EMAIL ? 'admin' : 'member'),
    })
    .returning();
  if (input.seed !== false) await seedUser(await testDeps(), user!.id);
  return user!;
}

/** Every module's per-user defaults (the categories, Unrecorded) for a user made with `seed: false`. */
export async function seedDefaults(scope: Scope): Promise<void> {
  await seedUser(await testDeps(), scope.userId);
}

/**
 * The scope of the user with `email` (TEST_EMAIL, the admin, by default), created with its defaults when it doesn't
 * exist yet. Safe to call after every resetDb. Pass the test's clock when it moves.
 */
export async function testScope(email = TEST_EMAIL, clock?: Clock): Promise<Scope> {
  const deps = await testDeps(clock ? { clock } : {});
  const user = (await userByEmail(deps.db, email)) ?? (await testUser(deps.db, { email }));
  return { db: deps.db, userId: user.id, clock: deps.clock };
}

/** What a fresh install holds: the test owner with its defaults. */
export async function seedAll(): Promise<void> {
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
export async function loggedInAgent(
  app: RequestListener,
  email = TEST_EMAIL,
): Promise<ReturnType<typeof request.agent>> {
  await testScope(email);
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD });
  if (res.status !== 204) throw new Error(`Test login failed with ${res.status}: ${JSON.stringify(res.body)}`);
  return agent;
}

/** What an account holds: its opening balance and every transaction on it. */
export async function balanceOf(scope: Scope, accountId: string): Promise<number> {
  const { accounts, transactions } = schema;
  const [row] = await scope.db
    .select({ minor: sql<string>`${accounts.openingBalanceMinor} + coalesce(sum(${transactions.amountMinor}), 0)` })
    .from(accounts)
    .leftJoin(transactions, eq(transactions.accountId, accounts.id))
    .where(eq(accounts.id, accountId))
    .groupBy(accounts.id);
  return Number(row!.minor);
}

/** The id of the user's system category, Unrecorded. */
export async function getUnrecordedId(scope: Scope): Promise<string> {
  const { categories } = schema;
  const [row] = await scope.db
    .select({ id: categories.id })
    .from(categories)
    .where(and(mine(categories, scope), eq(categories.kind, 'system')));
  return row!.id;
}
