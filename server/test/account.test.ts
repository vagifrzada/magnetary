import { readFileSync } from 'node:fs';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { fixedClock } from '../src/clock';
import { sessions } from '../src/db/schema';
import { loggedInAgent, resetDb, TEST_EMAIL, TEST_PASSWORD, testDeps, testModules, testUser } from './helpers';

const HOUR = 60 * 60 * 1000;
const CHROME_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

async function setup() {
  const clock = fixedClock('2026-12-08');
  const deps = await testDeps({ clock });
  const app = createApp(deps, testModules());
  return { clock, deps, app, agent: await loggedInAgent(app) };
}

/** A second login of the same user, from another browser. */
async function loginFrom(app: ReturnType<typeof createApp>, userAgent: string, email = TEST_EMAIL) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').set('User-Agent', userAgent).send({ email, password: TEST_PASSWORD });
  expect(res.status).toBe(204);
  return agent;
}

beforeEach(async () => {
  await resetDb((await testDeps()).db);
});

describe('PATCH /api/account/profile email', () => {
  it('changes the login email (lowercased), answers /me and keeps the password', async () => {
    const { app, agent } = await setup();
    const res = await agent.patch('/api/account/profile').send({ email: ' New@Test.Local ' });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('new@test.local');
    expect(res.body.settings).toBeDefined();
    const login = await request(app).post('/api/auth/login').send({ email: 'new@test.local', password: TEST_PASSWORD });
    expect(login.status).toBe(204);
  });

  it("answers 409 email_taken for another user's email, and allows your own", async () => {
    const { deps, agent } = await setup();
    await testUser(deps.db, { email: 'b@test.local' });
    const clash = await agent.patch('/api/account/profile').send({ email: 'B@test.local' });
    expect(clash.status).toBe(409);
    expect(clash.body).toEqual({ error: 'email_taken' });
    expect((await agent.patch('/api/account/profile').send({ email: TEST_EMAIL })).status).toBe(200);
    expect((await agent.patch('/api/account/profile').send({ email: 'nope' })).status).toBe(400);
  });
});

describe('POST /api/account/password', () => {
  it('changes the password, ends the other sessions and keeps this one', async () => {
    const { app, agent } = await setup();
    const other = await loginFrom(app, CHROME_MAC);
    const res = await agent.post('/api/account/password').send({ current: TEST_PASSWORD, next: 'brand-new-pass' });
    expect(res.status).toBe(204);
    expect((await agent.get('/api/auth/me')).status).toBe(200);
    expect((await other.get('/api/auth/me')).status).toBe(401);
    const old = await request(app).post('/api/auth/login').send({ email: TEST_EMAIL, password: TEST_PASSWORD });
    expect(old.status).toBe(401);
    const fresh = await request(app).post('/api/auth/login').send({ email: TEST_EMAIL, password: 'brand-new-pass' });
    expect(fresh.status).toBe(204);
  });

  it('answers 400 wrong_password, then 429 after 5 wrong tries even with the right one', async () => {
    const { agent } = await setup();
    const wrong = await agent.post('/api/account/password').send({ current: 'nope-nope', next: 'brand-new-pass' });
    expect(wrong.status).toBe(400);
    expect(wrong.body).toEqual({ error: 'wrong_password' });
    for (let i = 0; i < 4; i += 1) {
      await agent.post('/api/account/password').send({ current: 'nope-nope', next: 'brand-new-pass' });
    }
    const blocked = await agent.post('/api/account/password').send({ current: TEST_PASSWORD, next: 'brand-new-pass' });
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: 'too_many_attempts' });
  });

  it('refuses a short new password', async () => {
    const { agent } = await setup();
    expect((await agent.post('/api/account/password').send({ current: TEST_PASSWORD, next: 'short' })).status).toBe(
      400,
    );
  });
});

describe('signed-in devices', () => {
  it('lists the sessions newest first, names the device and marks the current one', async () => {
    const { app, agent } = await setup();
    await loginFrom(app, CHROME_MAC);
    const phone = await loginFrom(app, SAFARI_IPHONE);
    const res = await phone.get('/api/account/sessions');
    expect(res.status).toBe(200);
    expect(res.body.sessions.map((s: { device: string; current: boolean }) => [s.device, s.current])).toEqual([
      ['Safari on iPhone', true],
      ['Chrome on macOS', false],
      ['Unknown device', false],
    ]);
    type Parts = { browser: string | null; system: string | null };
    expect(res.body.sessions.map((s: Parts) => [s.browser, s.system])).toEqual([
      ['Safari', 'iPhone'],
      ['Chrome', 'macOS'],
      [null, null],
    ]);
    expect(
      (await agent.get('/api/account/sessions')).body.sessions.filter((s: { current: boolean }) => s.current),
    ).toHaveLength(1);
  });

  it('ends one other session, refuses the current one, and 404s for an unknown or another user’s id', async () => {
    const { app, deps, agent } = await setup();
    const mac = await loginFrom(app, CHROME_MAC);
    await testUser(deps.db, { email: 'b@test.local' });
    const theirs = await loginFrom(app, CHROME_MAC, 'b@test.local');
    const [theirSession] = (await theirs.get('/api/account/sessions')).body.sessions;
    const list = (await agent.get('/api/account/sessions')).body.sessions as { id: string; current: boolean }[];
    const current = list.find((s) => s.current)!;
    const macId = list.find((s) => !s.current)!.id;

    const self = await agent.delete(`/api/account/sessions/${current.id}`);
    expect(self.status).toBe(409);
    expect(self.body).toEqual({ error: 'current_session' });
    expect((await agent.delete(`/api/account/sessions/${theirSession.id}`)).status).toBe(404);
    expect((await agent.delete('/api/account/sessions/not-an-id')).status).toBe(404);
    expect((await theirs.get('/api/auth/me')).status).toBe(200);

    expect((await agent.delete(`/api/account/sessions/${macId}`)).status).toBe(204);
    expect((await mac.get('/api/auth/me')).status).toBe(401);
  });

  it('ends every session but this one', async () => {
    const { app, agent } = await setup();
    const mac = await loginFrom(app, CHROME_MAC);
    expect((await agent.delete('/api/account/sessions')).status).toBe(204);
    expect((await mac.get('/api/auth/me')).status).toBe(401);
    expect((await agent.get('/api/account/sessions')).body.sessions).toHaveLength(1);
  });

  it('notes a session as used at most once an hour', async () => {
    const { clock, deps, agent } = await setup();
    const lastUsed = async () => (await deps.db.select().from(sessions))[0]!.lastUsedAt.getTime();
    const first = await lastUsed();
    clock.advance(HOUR - 1000);
    await agent.get('/api/auth/me');
    expect(await lastUsed()).toBe(first);
    clock.advance(2000);
    await agent.get('/api/auth/me');
    expect(await lastUsed()).toBe(clock.now().getTime());
  });
});

describe('settings', () => {
  it('merges the keys of each patch, keeps the rest, and shows up in /me', async () => {
    const { agent } = await setup();
    const first = await agent.patch('/api/account/settings').send({ currency: 'AZN' });
    expect(first.status).toBe(200);
    expect(first.body.timeZone).toBe('Asia/Baku');
    expect(first.body.defaults).toEqual({ timeZone: 'Asia/Baku', weatherPlace: 'Baku' });
    const second = await agent.patch('/api/account/settings').send({ timeZone: 'America/New_York', theme: 'dark' });
    expect(second.body.settings).toMatchObject({ currency: 'AZN', theme: 'dark', timeZone: 'America/New_York' });
    expect(second.body.timeZone).toBe('America/New_York');
    expect((await agent.get('/api/account/settings')).body).toEqual(second.body);
    const me = await agent.get('/api/auth/me');
    expect(me.body).toMatchObject({ user: { email: TEST_EMAIL }, timeZone: 'America/New_York' });
    expect(me.body.settings.currency).toBe('AZN');
    const reset = await agent.patch('/api/account/settings').send({ timeZone: null });
    expect(reset.body.settings.timeZone).toBeNull();
    expect(reset.body.timeZone).toBe('Asia/Baku');
  });

  it('refuses a bad zone, an unknown tile, an unknown key and an empty patch', async () => {
    const { agent } = await setup();
    for (const body of [
      { timeZone: 'Mars/Base' },
      { home: { hidden: ['no-such-tile'], order: [] } },
      { language: 'en' },
      { locale: 'de' },
      {},
    ]) {
      expect((await agent.patch('/api/account/settings').send(body)).status).toBe(400);
    }
  });

  it('gives a user in New York another today from Home than a user in Baku at the same moment', async () => {
    const { clock, deps, app, agent } = await setup();
    await testUser(deps.db, { email: 'ny@test.local' });
    const ny = await loggedInAgent(app, 'ny@test.local');
    await ny.patch('/api/account/settings').send({ timeZone: 'America/New_York' });
    clock.advance(10 * HOUR); // 22:00 UTC: 02:00 on the 9th in Baku, 17:00 on the 8th in New York
    const baku = await agent.get('/api/home?currency=USD');
    const york = await ny.get('/api/home?currency=USD');
    expect([baku.body.today, york.body.today]).toEqual(['2026-12-09', '2026-12-08']);
    expect(york.body.tiles['home-clock']).toEqual({ ok: true, data: { timeZone: 'America/New_York' } });
    expect(baku.body.tiles['home-clock'].data).toEqual({ timeZone: 'Asia/Baku' });
  });

  it('leaves the tiles the user hid out of Home', async () => {
    const { agent } = await setup();
    expect((await agent.get('/api/home?currency=USD')).body.tiles['home-clock']).toBeDefined();
    await agent.patch('/api/account/settings').send({ home: { hidden: ['home-clock'], order: [] } });
    const home = await agent.get('/api/home?currency=USD');
    expect(home.body.tiles['home-clock']).toBeUndefined();
    expect(home.body.tiles['quotes-today']).toBeDefined();
  });
});

describe('POST /api/account/locate', () => {
  const fixture = (name: string) => readFileSync(new URL(`./fixtures/ipwhois/${name}`, import.meta.url), 'utf8');
  const SAN_JOSE = {
    name: 'San Jose',
    latitude: 37.3393939,
    longitude: -121.8949553,
    timeZone: 'America/Los_Angeles',
  };

  /** An app whose fetch answers `reply` and remembers the URLs it was asked for. */
  async function locateSetup(reply: () => Response) {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return reply();
    }) as unknown as typeof fetch;
    const deps = await testDeps({ clock: fixedClock('2026-12-08'), fetchImpl });
    const app = createApp(deps, testModules());
    return { urls, agent: await loggedInAgent(app) };
  }
  const found = () => new Response(fixture('203.0.113.7-found.json'));

  it('saves the device zone and the place of the request IP', async () => {
    const { urls, agent } = await locateSetup(found);
    const res = await agent
      .post('/api/account/locate')
      .set('X-Forwarded-For', '203.0.113.7')
      .send({ timeZone: 'America/Los_Angeles' });
    expect(res.status).toBe(200);
    expect(res.body.timeZone).toBe('America/Los_Angeles');
    expect(res.body.settings).toMatchObject({ timeZone: 'America/Los_Angeles', weather: SAN_JOSE, weatherAuto: true });
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('https://ipwho.is/203.0.113.7?');
    expect((await agent.get('/api/account/settings')).body).toEqual(res.body);
  });

  it('keeps a chosen weather place and never calls the service while weatherAuto is off', async () => {
    const { urls, agent } = await locateSetup(found);
    const berlin = { name: 'Berlin', latitude: 52.52, longitude: 13.41, timeZone: 'Europe/Berlin' };
    await agent.patch('/api/account/settings').send({ weather: berlin, weatherAuto: false });
    const res = await agent
      .post('/api/account/locate')
      .set('X-Forwarded-For', '203.0.113.7')
      .send({ timeZone: 'Europe/Berlin' });
    expect(res.body.settings).toMatchObject({ timeZone: 'Europe/Berlin', weather: berlin, weatherAuto: false });
    expect(urls).toEqual([]);
  });

  it('asks for the server’s own address when the request comes from loopback', async () => {
    const { urls, agent } = await locateSetup(found);
    const res = await agent.post('/api/account/locate').send({ timeZone: 'Asia/Baku' });
    expect(res.status).toBe(200);
    expect(res.body.settings.weather).toEqual(SAN_JOSE);
    expect(urls).toEqual(['https://ipwho.is/?fields=success,message,city,latitude,longitude,timezone']);
  });

  it('answers 200 with the zone saved and the weather untouched when the lookup fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { agent } = await locateSetup(() => new Response(fixture('10.0.0.1-reserved.json')));
    const res = await agent
      .post('/api/account/locate')
      .set('X-Forwarded-For', '203.0.113.9')
      .send({ timeZone: 'Europe/Berlin' });
    expect(res.status).toBe(200);
    expect(res.body.settings).toMatchObject({ timeZone: 'Europe/Berlin', weather: null });
    expect((await agent.post('/api/account/locate').send({ timeZone: 'Mars/Base' })).status).toBe(400);
  });
});

describe('a session without a stored device', () => {
  it('gets the browser’s user agent on its next request', async () => {
    const { deps, agent } = await setup();
    await deps.db.update(sessions).set({ userAgent: null });
    expect((await agent.get('/api/account/sessions')).body.sessions[0].device).toBe('Unknown device');
    await agent.get('/api/auth/me').set('User-Agent', CHROME_MAC);
    expect((await agent.get('/api/account/sessions')).body.sessions[0].device).toBe('Chrome on macOS');
  });
});
