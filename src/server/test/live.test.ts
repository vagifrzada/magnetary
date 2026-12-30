import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { RequestListener } from 'node:http';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { closeTestDb, loggedInAgent, resetDb, TEST_PASSWORD, TEST_TODAY, testDeps, testUser } from './helpers';
import { createApp } from './support/app';

const open: (() => void)[] = [];
beforeEach(async () => resetDb((await testDeps()).db));
afterAll(async () => {
  open.forEach((close) => close());
  await closeTestDb();
});

/** Another device of `email`'s, listening; `next()` waits for the next number it is sent. */
async function listen(app: RequestListener, email: string) {
  const login = await request(app).post('/api/auth/login').send({ email, password: TEST_PASSWORD });
  const server = http.createServer(app).listen(0, '127.0.0.1');
  await new Promise((ready) => server.once('listening', ready));
  const controller = new AbortController();
  open.push(() => (controller.abort(), server.close()));
  const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/live`, {
    headers: { cookie: login.headers['set-cookie']![0]!.split(';')[0]! },
    signal: controller.signal,
  });
  expect(response.headers.get('content-type')).toBe('text/event-stream');
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  const seen: number[] = [];
  void (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      for (const [, version] of value.matchAll(/data: (\d+)/g)) seen.push(Number(version));
    }
  })().catch(() => undefined);
  return { seen, count: (n: number) => expect.poll(() => seen.length, { timeout: 2_000 }).toBe(n) };
}

it('tells a person’s other devices at once when something is saved, and nobody else', async () => {
  const deps = await testDeps();
  const app = createApp(deps);
  const agent = await loggedInAgent(app);
  await testUser(deps.db, { email: 'other@test.local' });
  const mine = await listen(app, 'owner@test.local');
  const theirs = await listen(app, 'other@test.local');
  await mine.count(1);
  await theirs.count(1);

  const added = await agent.post(`/api/checklist/days/${TEST_TODAY}/items`).send({ text: 'Buy milk' });
  expect(added.status).toBe(201);
  await mine.count(2);
  expect(mine.seen[1]).toBe(mine.seen[0]! + 1);
  expect(added.headers['x-magnetary-version']).toBe(String(mine.seen[1]));

  // Reading, or a save that is refused, changes nothing.
  await agent.get(`/api/checklist/days/${TEST_TODAY}`).expect(200);
  await agent.post(`/api/checklist/days/${TEST_TODAY}/items`).send({}).expect(400);
  await agent.patch('/api/account/settings').send({ currency: 'AZN' }).expect(200);
  await agent.post(`/api/checklist/days/${TEST_TODAY}/items`).send({ text: 'Call home' }).expect(201);
  await mine.count(3);
  expect(mine.seen[2]).toBe(mine.seen[1]! + 1);
  expect(theirs.seen).toHaveLength(1);
});

it('needs a session', async () => {
  await request(createApp(await testDeps())).get('/api/live').expect(401);
});
