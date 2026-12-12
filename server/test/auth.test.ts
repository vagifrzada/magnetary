import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { hashPassword, verifyPassword } from '../src/auth/password';
import { fixedClock } from '../src/clock';
import { passwordFingerprint, revokeSessions } from '../src/auth/sessions';
import { sessions } from '../src/db/schema';
import { testDatabaseUrl } from './global-setup';
import { loggedInAgent, resetDb, TEST_PASSWORD, testDeps, testModules } from './helpers';

const DAY = 24 * 60 * 60 * 1000;
const run = promisify(execFile);
const serverDir = resolve(fileURLToPath(new URL('..', import.meta.url)));

async function setup(overrides: Parameters<typeof testDeps>[0] = {}) {
  const clock = fixedClock('2026-12-08');
  const deps = await testDeps({ clock, ...overrides });
  return { clock, deps, app: createApp(deps, testModules()) };
}

function sessionCookie(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = cookies.find((c) => c.startsWith('magnetary_session='));
  if (!cookie) throw new Error('no magnetary_session cookie');
  return cookie;
}

beforeEach(async () => {
  await resetDb((await testDeps()).db);
});

describe('POST /api/auth/login', () => {
  it('rejects a wrong password with 401 invalid_password', async () => {
    const { app } = await setup();
    const res = await request(app).post('/api/auth/login').send({ password: 'nope' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'invalid_password' });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('sets an httpOnly, lax, 90-day session cookie for the right password', async () => {
    const { app } = await setup();
    const res = await request(app).post('/api/auth/login').send({ password: TEST_PASSWORD });
    expect(res.status).toBe(204);
    const cookie = sessionCookie(res);
    expect(cookie).toContain('magnetary_session=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain(`Max-Age=${90 * 24 * 60 * 60}`);
    expect(cookie).not.toContain('Secure');
  });

  it('marks the cookie Secure when secure cookies are on', async () => {
    const { app } = await setup({ secureCookies: true });
    const res = await request(app).post('/api/auth/login').send({ password: TEST_PASSWORD });
    expect(sessionCookie(res)).toContain('Secure');
  });

  it('stores only the sha256 hex of the session token', async () => {
    const { app, deps } = await setup();
    const res = await request(app).post('/api/auth/login').send({ password: TEST_PASSWORD });
    const token = decodeURIComponent(sessionCookie(res).split(';')[0].slice('magnetary_session='.length));
    const rows = await deps.db.select().from(sessions);
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(rows[0].tokenHash).not.toBe(token);
    expect(rows[0].expiresAt).toEqual(new Date(Date.parse('2026-12-08T12:00:00Z') + 90 * DAY));
  });

  it('answers 400 when the password is missing', async () => {
    const { app } = await setup();
    const res = await request(app).post('/api/auth/login').send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation');
  });

  it('answers 400 for a malformed JSON body', async () => {
    const { app } = await setup();
    const res = await request(app).post('/api/auth/login').set('content-type', 'application/json').send('{"password":');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'invalid_json' });
  });
});

describe('login limiter', () => {
  it('answers 429 to the 6th attempt after 5 wrong passwords, even with the right one', async () => {
    const { app } = await setup();
    for (let i = 0; i < 5; i++) {
      expect((await request(app).post('/api/auth/login').send({ password: 'nope' })).status).toBe(401);
    }
    const wrong = await request(app).post('/api/auth/login').send({ password: 'nope' });
    expect(wrong.status).toBe(429);
    expect(wrong.body).toEqual({ error: 'too_many_attempts' });
    expect((await request(app).post('/api/auth/login').send({ password: TEST_PASSWORD })).status).toBe(429);
  });

  it('lets attempts through again once the 15-minute window has passed', async () => {
    const { app, clock } = await setup();
    for (let i = 0; i < 5; i++) await request(app).post('/api/auth/login').send({ password: 'nope' });
    clock.advance(15 * 60_000 + 1);
    expect((await request(app).post('/api/auth/login').send({ password: TEST_PASSWORD })).status).toBe(204);
  });

  it('forgets earlier failures after a successful login', async () => {
    const { app } = await setup();
    for (let i = 0; i < 4; i++) await request(app).post('/api/auth/login').send({ password: 'nope' });
    expect((await request(app).post('/api/auth/login').send({ password: TEST_PASSWORD })).status).toBe(204);
    for (let i = 0; i < 5; i++) {
      expect((await request(app).post('/api/auth/login').send({ password: 'nope' })).status).toBe(401);
    }
  });
});

describe('GET /api/auth/me', () => {
  it('answers 401 unauthorized without a session cookie', async () => {
    const { app } = await setup();
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'unauthorized' });
  });

  it('answers 401 for an unknown session token', async () => {
    const { app } = await setup();
    const res = await request(app).get('/api/auth/me').set('cookie', 'magnetary_session=forged');
    expect(res.status).toBe(401);
  });

  it('answers 200 for a logged-in agent', async () => {
    const { app } = await setup();
    const agent = await loggedInAgent(app);
    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('keeps the session for 90 days and expires it after', async () => {
    const { app, clock } = await setup();
    const agent = await loggedInAgent(app);
    clock.advance(89 * DAY);
    expect((await agent.get('/api/auth/me')).status).toBe(200);
    clock.advance(2 * DAY);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('ends the session', async () => {
    const { app, deps } = await setup();
    const agent = await loggedInAgent(app);
    const res = await agent.post('/api/auth/logout');
    expect(res.status).toBe(204);
    expect(sessionCookie(res)).toMatch(/magnetary_session=;/);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
    expect(await deps.db.select().from(sessions)).toEqual([]);
  });

  it('answers 401 without a session', async () => {
    const { app } = await setup();
    expect((await request(app).post('/api/auth/logout')).status).toBe(401);
  });
});

/** Logs in and returns the session cookie as a request header value. */
async function loginCookie(app: ReturnType<typeof createApp>): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ password: TEST_PASSWORD });
  return sessionCookie(res).split(';')[0]!;
}

describe('sessions and the password', () => {
  it('stores a fingerprint of the password hash with each session, never the hash itself', async () => {
    const { app, deps } = await setup();
    await request(app).post('/api/auth/login').send({ password: TEST_PASSWORD });
    const [row] = await deps.db.select().from(sessions);
    expect(row?.passwordFingerprint).toBe(createHash('sha256').update(deps.passwordHash).digest('hex').slice(0, 16));
    expect(row?.passwordFingerprint).toBe(passwordFingerprint(deps.passwordHash));
    expect(deps.passwordHash).not.toContain(row!.passwordFingerprint);
  });

  it('rejects a session made under one password hash after the app restarts with another', async () => {
    const { app } = await setup();
    const cookie = await loginCookie(app);
    expect((await request(app).get('/api/auth/me').set('cookie', cookie)).status).toBe(200);

    const newHash = await hashPassword('another-pass', 4);
    const restarted = createApp(
      await testDeps({ clock: fixedClock('2026-12-08'), passwordHash: newHash }),
      testModules(),
    );
    const res = await request(restarted).get('/api/auth/me').set('cookie', cookie);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'unauthorized' });
    expect((await request(restarted).get('/api/money/accounts').set('cookie', cookie)).status).toBe(401);
  });

  it('still accepts the session after a restart with the same hash', async () => {
    const { app, deps } = await setup();
    const cookie = await loginCookie(app);
    const restarted = createApp({ ...deps }, testModules());
    expect((await request(restarted).get('/api/auth/me').set('cookie', cookie)).status).toBe(200);
  });

  it('removes the sessions of an old password at login, so putting the old hash back does not revive them', async () => {
    const { app, deps } = await setup();
    const oldCookie = await loginCookie(app);
    const newHash = await hashPassword('another-pass', 4);
    const underNew = createApp({ ...deps, passwordHash: newHash }, testModules());
    expect((await request(underNew).post('/api/auth/login').send({ password: 'another-pass' })).status).toBe(204);

    const rows = await deps.db.select().from(sessions);
    expect(rows.map((row) => row.passwordFingerprint)).toEqual([passwordFingerprint(newHash)]);

    const underOld = createApp({ ...deps }, testModules());
    expect((await request(underOld).get('/api/auth/me').set('cookie', oldCookie)).status).toBe(401);
  });

  it('keeps the other sessions of the current password when someone logs in', async () => {
    const { app, deps } = await setup();
    const first = await loginCookie(app);
    await loginCookie(app);
    expect(await deps.db.select().from(sessions)).toHaveLength(2);
    expect((await request(app).get('/api/auth/me').set('cookie', first)).status).toBe(200);
  });

  it('lets the owner log in again under the new password', async () => {
    const { deps } = await setup();
    const newHash = await hashPassword('another-pass', 4);
    const restarted = createApp({ ...deps, passwordHash: newHash }, testModules());
    const agent = request.agent(restarted);
    expect((await agent.post('/api/auth/login').send({ password: 'another-pass' })).status).toBe(204);
    expect((await agent.get('/api/auth/me')).status).toBe(200);
  });
});

describe('revoking sessions', () => {
  it('revokeSessions empties the table and says how many it ended', async () => {
    const { app, deps } = await setup();
    await loggedInAgent(app);
    await loggedInAgent(app);
    expect(await revokeSessions(deps.db)).toBe(2);
    expect(await deps.db.select().from(sessions)).toEqual([]);
  });

  it('revokeSessions on an empty table ends none', async () => {
    const { deps } = await setup();
    expect(await revokeSessions(deps.db)).toBe(0);
  });

  it('the revoke-sessions script empties the table of the database named by DATABASE_URL', async () => {
    const { app, deps } = await setup();
    const cookie = await loginCookie(app);
    await loginCookie(app);
    const { stdout } = await run('npm', ['run', 'revoke-sessions'], {
      cwd: serverDir,
      env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    });
    expect(stdout).toContain('Ended 2 sessions');
    expect(await deps.db.select().from(sessions)).toEqual([]);
    expect((await request(app).get('/api/auth/me').set('cookie', cookie)).status).toBe(401);
  }, 30_000);
});

describe('password hashing', () => {
  it('hashes with bcrypt cost 12 by default and verifies only the right password', async () => {
    const hash = await hashPassword('dev-pass');
    expect(hash).toMatch(/^\$2[ab]\$12\$/);
    expect(await verifyPassword('dev-pass', hash)).toBe(true);
    expect(await verifyPassword('dev-pas', hash)).toBe(false);
  });

  it('never accepts a password when the stored hash is empty or malformed', async () => {
    expect(await verifyPassword('anything', '')).toBe(false);
    expect(await verifyPassword('anything', 'not-a-hash')).toBe(false);
  });
});
