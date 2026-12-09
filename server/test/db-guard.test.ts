import { afterEach, describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import { assertTestDatabase, testDatabaseRefusal } from './db-guard';
import setup from './global-setup';
import { resetDb } from './helpers';

describe('testDatabaseRefusal', () => {
  it.each([
    'postgres://board:board@localhost:5433/board_test',
    'postgres://board:board@127.0.0.1:5433/board_test_fixa',
  ])('accepts %s', (url) => {
    expect(testDatabaseRefusal(url)).toBeNull();
  });

  it('refuses a database whose name does not start with board_test', () => {
    expect(testDatabaseRefusal('postgres://board:board@localhost:5433/board')).toContain('Refusing to reset "board" on localhost');
  });

  it('refuses a board_test database on another host and names the host', () => {
    const message = testDatabaseRefusal('postgres://board:board@db.example.com:5432/board_test_x');
    expect(message).toContain('Refusing to reset "board_test_x" on db.example.com');
    expect(message).toContain('localhost or 127.0.0.1');
  });
});

describe('assertTestDatabase', () => {
  it('throws the refusal and returns quietly for a test database', () => {
    expect(() => assertTestDatabase('postgres://board:board@localhost:5433/board_test')).not.toThrow();
    expect(() => assertTestDatabase('postgres://board:board@localhost:5433/board')).toThrow(/Refusing to reset "board"/);
  });
});

describe('resetDb', () => {
  it('refuses to empty a database whose name does not start with board_test, before connecting to it', async () => {
    // Port 1 has nothing listening, so any connection attempt would fail with ECONNREFUSED instead.
    const { db, pool } = createDb('postgres://board:board@localhost:1/board');
    try {
      await expect(resetDb(db)).rejects.toThrow(/Refusing to reset "board" on localhost/);
    } finally {
      await pool.end();
    }
  });

  it('refuses a board_test database on another host', async () => {
    const { db, pool } = createDb('postgres://board:board@db.example.com:5432/board_test_x');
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
    process.env.TEST_DATABASE_URL = 'postgres://board:board@localhost:1/board';
    await expect(setup()).rejects.toThrow(/Refusing to reset "board"/);
  });
});
