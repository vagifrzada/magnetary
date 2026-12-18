import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createApp } from '../src/app';
import { createLoginLimiter } from '../src/auth/limiter';
import { hashPassword, verifyPassword } from '../src/auth/password';
import { fixedClock } from '../src/clock';
import { revokeSessions } from '../src/auth/sessions';
import { bootstrapOwner, setPassword } from '../src/auth/users';
import { sessions, users } from '../src/db/schema';
import { testDatabaseUrl } from './global-setup';
import { loggedInAgent, resetDb, TEST_EMAIL, TEST_PASSWORD, testDeps, testModules, testUser } from './helpers';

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

const login = (app: ReturnType<typeof createApp>, password: string, email = TEST_EMAIL) =>
  request(app).post('/api/auth/login').send({ email, password });

beforeEach(async () => {
  const { db } = await testDeps();
  await resetDb(db);
  await testUser(db);
});

describe('POST /api/auth/login', () => {
  it('rejects a wrong password with 401 invalid_credentials', async () => {
    const { app } = await setup();
    const res = await login(app, 'nope');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'invalid_credentials' });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('answers an unknown email exactly like a wrong password', async () => {
    const { app } = await setup();
    const res = await login(app, TEST_PASSWORD, 'nobody@test.local');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'invalid_credentials' });
  });

  it('logs in whatever the case and spaces around the email', async () => {
    const { app } = await setup();
    const agent = request.agent(app);
    expect(
      (await agent.post('/api/auth/login').send({ email: ' Owner@Test.LOCAL ', password: TEST_PASSWORD })).status,
    ).toBe(204);
    const me = await agent.get('/api/auth/me');
    expect(me.body.user).toEqual({ id: expect.any(String), email: TEST_EMAIL, name: 'Owner', role: 'admin' });
  });

  it('refuses a user who is turned off', async () => {
    const { app, deps } = await setup();
    await deps.db.update(users).set({ disabledAt: new Date() }).where(eq(users.email, TEST_EMAIL));
    expect((await login(app, TEST_PASSWORD)).body).toEqual({ error: 'invalid_credentials' });
  });

  it('sets an httpOnly, lax, 90-day session cookie for the right password', async () => {
    const { app } = await setup();
    const res = await login(app, TEST_PASSWORD);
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
    const res = await login(app, TEST_PASSWORD);
    expect(sessionCookie(res)).toContain('Secure');
  });

  it('stores only the sha256 hex of the session token', async () => {
    const { app, deps } = await setup();
    const res = await login(app, TEST_PASSWORD);
    const token = decodeURIComponent(sessionCookie(res).split(';')[0].slice('magnetary_session='.length));
    const rows = await deps.db.select().from(sessions);
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(rows[0].tokenHash).not.toBe(token);
    expect(rows[0].expiresAt).toEqual(new Date(Date.parse('2026-12-08T12:00:00Z') + 90 * DAY));
  });

  it('answers 400 when the password is missing', async () => {
    const { app } = await setup();
    const res = await request(app).post('/api/auth/login').send({ email: TEST_EMAIL });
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
      expect((await login(app, 'nope')).status).toBe(401);
    }
    const wrong = await login(app, 'nope');
    expect(wrong.status).toBe(429);
    expect(wrong.body).toEqual({ error: 'too_many_attempts' });
    expect((await login(app, TEST_PASSWORD)).status).toBe(429);
  });

  it('lets attempts through again once the 15-minute window has passed', async () => {
    const { app, clock } = await setup();
    for (let i = 0; i < 5; i++) await login(app, 'nope');
    clock.advance(15 * 60_000 + 1);
    expect((await login(app, TEST_PASSWORD)).status).toBe(204);
  });

  it('blocks an email after 10 failures in 15 minutes, wherever they came from', () => {
    const clock = fixedClock('2026-12-08');
    const limiter = createLoginLimiter(clock, 10, 15 * 60_000);
    for (let i = 0; i < 10; i++) limiter.recordFailure(TEST_EMAIL);
    expect(limiter.isBlocked(TEST_EMAIL)).toBe(true);
    expect(limiter.isBlocked('other@test.local')).toBe(false);
    clock.advance(15 * 60_000 + 1);
    expect(limiter.isBlocked(TEST_EMAIL)).toBe(false);
  });

  it('forgets earlier failures after a successful login', async () => {
    const { app } = await setup();
    for (let i = 0; i < 4; i++) await login(app, 'nope');
    expect((await login(app, TEST_PASSWORD)).status).toBe(204);
    for (let i = 0; i < 5; i++) {
      expect((await login(app, 'nope')).status).toBe(401);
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

  it('answers the logged-in user', async () => {
    const { app } = await setup();
    const agent = await loggedInAgent(app);
    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: TEST_EMAIL, role: 'admin' });
  });

  it('ends an open session once the user is turned off', async () => {
    const { app, deps } = await setup();
    const agent = await loggedInAgent(app);
    await deps.db.update(users).set({ disabledAt: new Date() }).where(eq(users.email, TEST_EMAIL));
    expect((await agent.get('/api/auth/me')).status).toBe(401);
    expect((await agent.get('/api/money/accounts')).status).toBe(401);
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

describe('PATCH /api/account/profile', () => {
  it('renames the logged-in user only, trimmed, and refuses an empty name', async () => {
    const { app, deps } = await setup();
    await testUser(deps.db, { email: 'b@test.local' });
    const agent = await loggedInAgent(app);
    const res = await agent.patch('/api/account/profile').send({ name: '  Sam  ' });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: TEST_EMAIL, name: 'Sam' });
    expect((await agent.get('/api/auth/me')).body.user.name).toBe('Sam');
    const [other] = await deps.db.select().from(users).where(eq(users.email, 'b@test.local'));
    expect(other!.name).toBe('b');
    expect((await agent.patch('/api/account/profile').send({ name: ' ' })).status).toBe(400);
    expect((await agent.patch('/api/account/profile').send({ name: 'X', role: 'admin' })).status).toBe(400);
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

describe('the desktop app', () => {
  const nativeLogin = (app: ReturnType<typeof createApp>) =>
    request(app)
      .post('/api/auth/login')
      .set('X-Magnetary-Client', 'desktop')
      .set('User-Agent', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Magnetary/0.1.0')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD });

  it('gets the token in the body and no cookie, then uses it as a bearer header', async () => {
    const { app } = await setup();
    const res = await nativeLogin(app);
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(typeof res.body.token).toBe('string');
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${res.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(TEST_EMAIL);
    expect((await request(app).get('/api/auth/me').set('Authorization', 'Bearer nope')).status).toBe(401);
  });

  it('slides a bearer session to 90 days from its last use, while a cookie session keeps 90 days from login', async () => {
    const { app, clock } = await setup();
    const { token } = (await nativeLogin(app)).body as { token: string };
    const cookie = await loginCookie(app);
    const bearerMe = () => request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    const cookieMe = () => request(app).get('/api/auth/me').set('Cookie', cookie);
    clock.advance(60 * DAY);
    expect((await bearerMe()).status).toBe(200);
    expect((await cookieMe()).status).toBe(200);
    clock.advance(60 * DAY);
    expect((await bearerMe()).status).toBe(200);
    expect((await cookieMe()).status).toBe(401);
  });

  it('logs out with the bearer header, ending only that session', async () => {
    const { app, deps } = await setup();
    const { token } = (await nativeLogin(app)).body as { token: string };
    await loginCookie(app);
    const res = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(204);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
    expect(await deps.db.select().from(sessions)).toHaveLength(1);
  });

  it('names the app in the signed-in devices', async () => {
    const { app } = await setup();
    const { token } = (await nativeLogin(app)).body as { token: string };
    const res = await request(app).get('/api/account/sessions').set('Authorization', `Bearer ${token}`);
    expect(res.body.sessions[0]).toMatchObject({ browser: 'Magnetary', system: 'macOS' });
  });

  it('answers a preflight from the app origin and gives other origins no CORS headers', async () => {
    const { app } = await setup();
    const ok = await request(app)
      .options('/api/auth/me')
      .set('Origin', 'tauri://localhost')
      .set('Access-Control-Request-Headers', 'authorization');
    expect(ok.status).toBe(204);
    expect(ok.headers['access-control-allow-origin']).toBe('tauri://localhost');
    expect(ok.headers['access-control-allow-headers']).toMatch(/Authorization/);
    expect(ok.headers['access-control-allow-credentials']).toBeUndefined();
    const other = await request(app).options('/api/auth/me').set('Origin', 'https://evil.example');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
    const plain = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(plain.headers['access-control-allow-origin']).toBeUndefined();
  });
});

/** Logs in and returns the session cookie as a request header value. */
async function loginCookie(app: ReturnType<typeof createApp>, email = TEST_EMAIL): Promise<string> {
  const res = await login(app, TEST_PASSWORD, email);
  return sessionCookie(res).split(';')[0]!;
}

describe('sessions and passwords', () => {
  it('ties each session to its user', async () => {
    const { app, deps } = await setup();
    await login(app, TEST_PASSWORD);
    const [owner] = await deps.db.select().from(users).where(eq(users.email, TEST_EMAIL));
    const [row] = await deps.db.select().from(sessions);
    expect(row?.userId).toBe(owner!.id);
  });

  it('setPassword ends every session of that user and none of anyone else', async () => {
    const { app, deps } = await setup();
    const member = await testUser(deps.db, { email: 'b@test.local' });
    const ownerCookie = await loginCookie(app);
    const memberCookie = await loginCookie(app, 'b@test.local');
    const [owner] = await deps.db.select().from(users).where(eq(users.email, TEST_EMAIL));
    await setPassword(deps.db, owner!.id, await hashPassword('another-pass', 4));
    expect((await request(app).get('/api/auth/me').set('cookie', ownerCookie)).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('cookie', memberCookie)).status).toBe(200);
    expect((await login(app, 'another-pass')).status).toBe(204);
    expect(member.role).toBe('member');
  });

  it('keeps the other sessions when someone logs in again', async () => {
    const { app, deps } = await setup();
    const first = await loginCookie(app);
    await loginCookie(app);
    expect(await deps.db.select().from(sessions)).toHaveLength(2);
    expect((await request(app).get('/api/auth/me').set('cookie', first)).status).toBe(200);
  });
});

describe('bootstrapOwner', () => {
  async function pendingAdmin() {
    const { db } = await testDeps();
    await resetDb(db);
    await db.insert(users).values({ email: 'owner@magnetary.local', name: 'Owner', passwordHash: '', role: 'admin' });
    return db;
  }

  it('fills the migration’s admin from the env, so the owner logs in with the email and the old password', async () => {
    const db = await pendingAdmin();
    const hash = await hashPassword('old-pass', 4);
    await bootstrapOwner(db, { email: ' Me@Example.com ', name: 'Sam', passwordHash: hash });
    const [row] = await db.select().from(users);
    expect(row).toMatchObject({ email: 'me@example.com', name: 'Sam', passwordHash: hash, role: 'admin' });
    const { app } = await setup();
    expect((await login(app, 'old-pass', 'me@example.com')).status).toBe(204);
  });

  it('leaves an admin that already has a password alone', async () => {
    const { db } = await testDeps();
    const [before] = await db.select().from(users);
    await bootstrapOwner(db, { email: 'other@example.com', passwordHash: await hashPassword('x', 4) });
    const [after] = await db.select().from(users);
    expect(after).toEqual(before);
  });

  it('says what to set when the env lacks the email or the hash', async () => {
    const db = await pendingAdmin();
    await expect(bootstrapOwner(db, { passwordHash: 'h' })).rejects.toThrow(
      'Set MAGNETARY_OWNER_EMAIL and MAGNETARY_PASSWORD_HASH in .env to finish setting up the owner account.',
    );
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

  it('revokeSessions for one user ends only theirs', async () => {
    const { app, deps } = await setup();
    const member = await testUser(deps.db, { email: 'b@test.local' });
    await loginCookie(app);
    await loginCookie(app, 'b@test.local');
    expect(await revokeSessions(deps.db, member.id)).toBe(1);
    expect(await deps.db.select().from(sessions)).toHaveLength(1);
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
