import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { fixedClock } from '../src/clock';
import { loggedInAgent, resetDb, testDeps, testModules } from './helpers';

const DAY = 24 * 60 * 60 * 1000;
const MEMBER = { name: 'Leyla', email: 'leyla@test.local', password: 'member-pass' };

async function setup() {
  const clock = fixedClock('2026-12-08');
  const deps = await testDeps({ clock });
  const app = createApp(deps, testModules());
  const admin = await loggedInAgent(app);
  return { clock, app, admin };
}

const tokenOf = (path: string) => path.split('/').pop()!;

async function invite(admin: request.Agent): Promise<string> {
  const res = await admin.post('/api/admin/invites');
  expect(res.status).toBe(201);
  expect(res.body.path).toMatch(/^\/join\/[\w-]{43}$/);
  return tokenOf(res.body.path);
}

async function join(app: ReturnType<typeof createApp>, token: string, body: Partial<typeof MEMBER> = {}) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/join').send({ token, ...MEMBER, ...body });
  return { agent, res };
}

beforeEach(async () => {
  await resetDb((await testDeps()).db);
});

describe('invite links', () => {
  it('lets a new member join once, logged in and with the default categories', async () => {
    const { app, admin } = await setup();
    const token = await invite(admin);
    expect((await request(app).get(`/api/auth/links/${token}`)).body).toEqual({ kind: 'invite', email: null });

    const { agent, res } = await join(app, token);
    expect(res.status).toBe(201);
    const me = await agent.get('/api/auth/me');
    expect(me.body.user).toMatchObject({ name: 'Leyla', email: 'leyla@test.local', role: 'member' });
    const categories = await agent.get('/api/money/categories');
    expect(categories.status).toBe(200);
    expect(JSON.stringify(categories.body)).toContain('Groceries');

    expect((await join(app, token, { email: 'other@test.local' })).res.status).toBe(410);
    expect((await request(app).get(`/api/auth/links/${token}`)).status).toBe(410);
  });

  it('expires after 7 days', async () => {
    const { app, admin, clock } = await setup();
    const token = await invite(admin);
    clock.advance(7 * DAY + 1);
    const { res } = await join(app, token);
    expect(res.status).toBe(410);
    expect(res.body).toEqual({ error: 'link_expired' });
  });

  it('refuses an email that already has an account, whatever its case, and keeps the link usable', async () => {
    const { app, admin } = await setup();
    const token = await invite(admin);
    const taken = await join(app, token, { email: ' OWNER@test.local ' });
    expect(taken.res.status).toBe(409);
    expect(taken.res.body).toEqual({ error: 'email_taken' });
    expect((await join(app, token)).res.status).toBe(201);
  });

  it('refuses a short password without using the link', async () => {
    const { app, admin } = await setup();
    const token = await invite(admin);
    expect((await join(app, token, { password: 'short' })).res.status).toBe(400);
    expect((await join(app, token)).res.status).toBe(201);
  });
});

describe('the family admin', () => {
  async function withMember() {
    const ctx = await setup();
    const { agent } = await join(ctx.app, await invite(ctx.admin));
    const list = await ctx.admin.get('/api/admin/users');
    const member = list.body.find((user: { email: string }) => user.email === MEMBER.email);
    return { ...ctx, member: agent, memberId: member.id as string, list: list.body };
  }

  it('lists everyone, oldest first, with nothing of their data', async () => {
    const { list } = await withMember();
    expect(list).toEqual([
      expect.objectContaining({ email: 'owner@test.local', role: 'admin', disabled: false }),
      expect.objectContaining({ email: MEMBER.email, name: 'Leyla', role: 'member', disabled: false }),
    ]);
    expect(Object.keys(list[0]).sort()).toEqual(['createdAt', 'disabled', 'email', 'id', 'lastSeenAt', 'name', 'role']);
  });

  it('is closed to members', async () => {
    const { member } = await withMember();
    for (const res of [await member.get('/api/admin/users'), await member.post('/api/admin/invites')]) {
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: 'forbidden' });
    }
  });

  it('makes a reset link that ends the old sessions and sets the new password; an older link stops working', async () => {
    const { app, admin, member, memberId } = await withMember();
    const first = tokenOf((await admin.post(`/api/admin/users/${memberId}/reset-link`)).body.path);
    const second = await admin.post(`/api/admin/users/${memberId}/reset-link`);
    expect(second.status).toBe(201);
    const token = tokenOf(second.body.path);
    expect((await request(app).get(`/api/auth/links/${token}`)).body).toEqual({ kind: 'reset', email: MEMBER.email });
    expect(
      (await request(app).post('/api/auth/reset').send({ token: first, password: 'new-member-pass' })).status,
    ).toBe(410);

    const fresh = request.agent(app);
    expect((await fresh.post('/api/auth/reset').send({ token, password: 'new-member-pass' })).status).toBe(204);
    expect((await fresh.get('/api/auth/me')).status).toBe(200);
    expect((await member.get('/api/auth/me')).status).toBe(401);
    const login = (password: string) => request(app).post('/api/auth/login').send({ email: MEMBER.email, password });
    expect((await login(MEMBER.password)).status).toBe(401);
    expect((await login('new-member-pass')).status).toBe(204);
  });

  it('turns a member off (ending their session) and on again, but never yourself', async () => {
    const { app, admin, member, memberId, list } = await withMember();
    expect((await admin.patch(`/api/admin/users/${memberId}`).send({ disabled: true })).status).toBe(204);
    expect((await member.get('/api/auth/me')).status).toBe(401);
    const login = () => request(app).post('/api/auth/login').send({ email: MEMBER.email, password: MEMBER.password });
    expect((await login()).status).toBe(401);

    expect((await admin.patch(`/api/admin/users/${memberId}`).send({ disabled: false })).status).toBe(204);
    expect((await login()).status).toBe(204);

    const self = await admin.patch(`/api/admin/users/${list[0].id}`).send({ disabled: true });
    expect(self.status).toBe(409);
    expect(self.body).toEqual({ error: 'cannot_disable_self' });
  });

  it('answers 404 for an unknown user', async () => {
    const { admin } = await setup();
    const id = '99999999-9999-4999-8999-999999999999';
    expect((await admin.post(`/api/admin/users/${id}/reset-link`)).status).toBe(404);
    expect((await admin.patch(`/api/admin/users/${id}`).send({ disabled: true })).status).toBe(404);
  });
});
