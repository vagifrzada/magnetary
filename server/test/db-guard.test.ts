import { afterEach, describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import { assertTestDatabase, testDatabaseRefusal } from './db-guard';
import setup from './global-setup';
import { resetDb } from './helpers';

describe('testDatabaseRefusal', () => {
  it.each([
    'postgres://magnetary:magnetary@localhost:5433/magnetary_test',
    'postgres://magnetary:magnetary@127.0.0.1:5433/magnetary_test_fixa',
  ])('accepts %s', (url) => {
    expect(testDatabaseRefusal(url)).toBeNull();
  });

  it('refuses a database whose name does not start with magnetary_test', () => {
    expect(testDatabaseRefusal('postgres://magnetary:magnetary@localhost:5433/magnetary')).toContain('Refusing to reset "magnetary" on localhost');
  });

  it('refuses a magnetary_test database on another host and names the host', () => {
    const message = testDatabaseRefusal('postgres://magnetary:magnetary@db.example.com:5432/magnetary_test_x');
    expect(message).toContain('Refusing to reset "magnetary_test_x" on db.example.com');
    expect(message).toContain('localhost or 127.0.0.1');
  });
});

describe('assertTestDatabase', () => {
  it('throws the refusal and returns quietly for a test database', () => {
    expect(() => assertTestDatabase('postgres://magnetary:magnetary@localhost:5433/magnetary_test')).not.toThrow();
    expect(() => assertTestDatabase('postgres://magnetary:magnetary@localhost:5433/magnetary')).toThrow(/Refusing to reset "magnetary"/);
  });
});

describe('resetDb', () => {
  it('refuses to empty a database whose name does not start with magnetary_test, before connecting to it', async () => {
    // Port 1 has nothing listening, so any connection attempt would fail with ECONNREFUSED instead.
    const { db, pool } = createDb('postgres://magnetary:magnetary@localhost:1/magnetary');
    try {
      await expect(resetDb(db)).rejects.toThrow(/Refusing to reset "magnetary" on localhost/);
    } finally {
      await pool.end();
    }
  });

  it('refuses a magnetary_test database on another host', async () => {
    const { db, pool } = createDb('postgres://magnetary:magnetary@db.example.com:5432/magnetary_test_x');
    try {
      await expect(resetDb(db)).rejects.toThrow(/db\.example\.com/);
    } finally {
      await pool.end();
    }
  });
});

describe('global setup', () => {
  const original = process.env.TEST_DATABASE_URL;
  afterEach(() => {
    process.env.TEST_DATABASE_URL = original;
  });

  it('refuses to migrate a database that is not a local test database', async () => {
    process.env.TEST_DATABASE_URL = 'postgres://magnetary:magnetary@localhost:1/magnetary';
    await expect(setup()).rejects.toThrow(/Refusing to reset "magnetary"/);
  });
});
