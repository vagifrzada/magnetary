import request from 'supertest';
import { expect, it } from 'vitest';
import { createApp } from '../src/app';
import { fixedClock, systemClock } from '../src/clock';
import { createDb } from '../src/db/client';
import { testDeps } from './helpers';

it('GET /api/health reports the database is reachable', async () => {
  const res = await request(createApp(await testDeps())).get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ ok: true, db: true });
});

it('GET /api/health answers 503 when the database is unreachable', async () => {
  const { db, pool } = createDb('postgres://board:board@127.0.0.1:1/nowhere');
  try {
    const res = await request(createApp(await testDeps({ db }))).get('/api/health');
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
