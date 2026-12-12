import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { count } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it } from 'vitest';
import { systemClock } from '../src/clock';
import { accounts, bills, categories, dayItems, fxRates } from '../src/db/schema';
import { testDatabaseUrl } from './global-setup';
import { resetDb, testDeps } from './helpers';

const run = promisify(execFile);
const serverDir = resolve(fileURLToPath(new URL('..', import.meta.url)));

function reset(databaseUrl: string) {
  return run('npm', ['run', 'e2e:reset'], {
    cwd: serverDir,
    env: { ...process.env, TEST_DATABASE_URL: databaseUrl, APP_TZ: 'Asia/Baku' },
  });
}

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
});

describe('e2e-reset script', () => {
  it('refuses a database whose name does not start with magnetary_test, before connecting to it', async () => {
    // Port 1 has nothing listening, so any connection attempt would fail with ECONNREFUSED instead.
    const failure = await reset('postgres://magnetary:magnetary@localhost:1/magnetary').then(
      () => null,
      (error: { code: number; stderr: string }) => error,
    );
    expect(failure?.code).toBe(1);
    expect(failure?.stderr).toContain('Refusing to reset "magnetary"');
    expect(failure?.stderr).not.toContain('ECONNREFUSED');
  }, 30_000);

  it('refuses a magnetary_test database on another host, before connecting to it', async () => {
    const failure = await reset('postgres://magnetary:magnetary@db.example.com:5432/magnetary_test_x').then(
      () => null,
      (error: { code: number; stderr: string }) => error,
    );
    expect(failure?.code).toBe(1);
    expect(failure?.stderr).toContain('Refusing to reset "magnetary_test_x"');
    expect(failure?.stderr).toContain('db.example.com');
    expect(failure?.stderr).toContain('localhost or 127.0.0.1');
    expect(failure?.stderr).not.toContain('ENOTFOUND');
  }, 30_000);

  it('empties a magnetary_test database, seeds the defaults and stores the fixture rates under today in Baku', async () => {
    const { db } = await testDeps();
    await db.insert(accounts).values({
      name: 'Old',
      type: 'cash',
      currency: 'AZN',
      openingBalanceMinor: 100,
      openedOn: '2026-12-01',
    });
    await db.insert(dayItems).values({ createdFor: '2026-12-01', text: 'Old to-do' });

    const { stdout } = await reset(testDatabaseUrl());

    expect(stdout).toContain('defaults seeded');
    const total = async (table: PgTable) => (await db.select({ n: count() }).from(table))[0]?.n;
    expect(await total(accounts)).toBe(0);
    expect(await total(dayItems)).toBe(0);
    expect(await total(categories)).toBe(17);
    expect(await total(bills)).toBe(2);
    const rates = await db.select().from(fxRates).orderBy(fxRates.code);
    const today = systemClock('Asia/Baku').today();
    expect(rates.map(({ date, code }) => `${date} ${code}`)).toEqual(
      ['EUR', 'GBP', 'GEL', 'RUB', 'TRY', 'USD'].map((code) => `${today} ${code}`),
    );
    expect(rates.find((rate) => rate.code === 'USD')?.aznPerUnit).toBe(1.7);
  }, 30_000);
});
