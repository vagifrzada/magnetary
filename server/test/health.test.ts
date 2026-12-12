import request from 'supertest';
import { expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { fixedClock, systemClock } from '../src/clock';
import { createDb } from '../src/db/client';
import { testDeps, testModules } from './helpers';

it('GET /api/health reports the database is reachable', async () => {
  const res = await request(createApp(await testDeps(), testModules())).get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ ok: true, db: true });
});

it('GET /api/health answers 503 when the database is unreachable', async () => {
  const { db, pool } = createDb('postgres://magnetary:magnetary@127.0.0.1:1/nowhere');
  try {
    const res = await request(createApp(await testDeps({ db }), testModules())).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ ok: false, db: false });
  } finally {
    await pool.end();
  }
});

it('systemClock gives the Baku date, not the UTC date', () => {
  const clock = systemClock('Asia/Baku', () => new Date('2026-12-31T20:30:00Z'));
  expect(clock.today()).toBe('2027-01-01');
});

it('systemClock reads the current time on every call', () => {
  let now = new Date('2026-12-08T10:00:00Z');
  const clock = systemClock('Asia/Baku', () => now);
  expect(clock.today()).toBe('2026-12-08');
  now = new Date('2026-12-08T20:00:00Z');
  expect(clock.today()).toBe('2026-12-09');
  expect(clock.now()).toEqual(now);
});

it('fixedClock starts on the given date and advances by milliseconds', () => {
  const clock = fixedClock('2026-12-08');
  expect(clock.today()).toBe('2026-12-08');
  const start = clock.now().getTime();
  clock.advance(91 * 24 * 60 * 60 * 1000);
  expect(clock.today()).toBe('2027-03-09');
  expect(clock.now().getTime() - start).toBe(91 * 24 * 60 * 60 * 1000);
});

it('fixedClock follows the Baku calendar day by default', () => {
  const clock = fixedClock('2026-12-08');
  expect(clock.today()).toBe('2026-12-08');
  // Baku is UTC+4, so 19:59:59Z is 23:59:59 on the 8th and 20:00:00Z is midnight.
  clock.advance(Date.parse('2026-12-08T19:59:59Z') - clock.now().getTime());
  expect(clock.today()).toBe('2026-12-08');
  clock.advance(1000);
  expect(clock.today()).toBe('2026-12-09');
});

it('fixedClock starts on the given date in any time zone', () => {
  expect(fixedClock('2026-12-08', 'UTC').today()).toBe('2026-12-08');
  expect(fixedClock('2026-12-08', 'America/Los_Angeles').today()).toBe('2026-12-08');
  expect(fixedClock('2026-12-08', 'Pacific/Kiritimati').today()).toBe('2026-12-08');
});

it('createDb keeps the process alive when the pool emits an error', async () => {
  const { pool } = createDb('postgres://magnetary:magnetary@127.0.0.1:1/nowhere');
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect(pool.listenerCount('error')).toBeGreaterThanOrEqual(1);
    expect(() => pool.emit('error', new Error('connection terminated'))).not.toThrow();
    expect(log).toHaveBeenCalledTimes(1);
  } finally {
    log.mockRestore();
    await pool.end();
  }
});
