import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';
import { createApp } from './support/app';
import { loggedInAgent, resetDb, testDeps } from './helpers';

const someId = '0b6f3a7e-2c4d-4e1f-9a8b-1c2d3e4f5a6b';

const guarded: [method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string][] = [
  ['get', '/api/money/categories'],
  ['post', '/api/money/categories'],
  ['patch', `/api/money/categories/${someId}`],
  ['get', `/api/money/categories/${someId}/usage`],
  ['delete', `/api/money/categories/${someId}`],
  ['get', '/api/money/accounts'],
  ['post', `/api/money/accounts/${someId}/set-balance`],
  ['get', '/api/money/transactions'],
  ['post', '/api/money/transactions'],
  ['delete', `/api/money/transactions/${someId}`],
  ['post', '/api/money/transfers'],
  ['post', '/api/money/crypto-moves'],
  ['get', '/api/checklist/days/2026-12-08'],
  ['put', '/api/checklist/days/2026-12-08/note'],
  ['post', '/api/checklist/days/2026-12-08/fill'],
  ['patch', `/api/checklist/day-items/${someId}`],
  ['patch', `/api/checklist/days/2026-12-08/template-items/${someId}`],
  ['delete', `/api/checklist/days/2026-12-08/template-items/${someId}`],
  ['post', '/api/checklist/days/2026-12-08/archive'],
  ['post', '/api/checklist/days/2026-12-08/restore'],
  ['delete', '/api/checklist/days/2026-12-08/archived'],
  ['get', '/api/checklist/templates'],
  ['post', '/api/checklist/templates'],
  ['get', `/api/checklist/templates/${someId}`],
  ['patch', `/api/checklist/templates/${someId}`],
  ['post', `/api/checklist/templates/${someId}/items`],
  ['post', `/api/checklist/templates/${someId}/reorder`],
  ['patch', `/api/checklist/template-items/${someId}`],
  ['get', '/api/expenses/bills'],
  ['post', '/api/expenses/bills'],
  ['get', `/api/expenses/bills/${someId}`],
  ['patch', `/api/expenses/bills/${someId}`],
  ['get', '/api/expenses/months/2026-12'],
  ['post', `/api/expenses/months/2026-12/bills/${someId}/pay`],
  ['post', `/api/expenses/month-bills/${someId}/pay`],
  ['delete', `/api/expenses/month-bills/${someId}/pay`],
  ['post', '/api/expenses/months/2026-12/bills'],
  ['delete', `/api/expenses/months/2026-12/bills/${someId}`],
  ['delete', `/api/expenses/month-bills/${someId}`],
  ['put', '/api/expenses/months/2026-12/note'],
  ['get', '/api/crypto/wallets'],
  ['post', '/api/crypto/wallets'],
  ['get', `/api/crypto/wallets/${someId}`],
  ['patch', `/api/crypto/wallets/${someId}`],
  ['post', `/api/crypto/wallets/${someId}/refresh`],
  ['post', '/api/crypto/wallets/refresh'],
  ['put', '/api/crypto/token-modes'],
  ['get', '/api/home?currency=USD'],
  ['get', '/api/expenses/analytics?month=2026-12&currency=USD'],
  ['get', '/api/money/networth?currency=USD'],
  ['get', '/api/anything-else'],
];

beforeEach(async () => {
  await resetDb((await testDeps()).db);
});

it.each(guarded)('%s %s answers 401 without a session', async (method, path) => {
  const app = createApp(await testDeps());
  const res = await request(app)[method](path).send({});
  expect(res.status).toBe(401);
  expect(res.body).toEqual({ error: 'unauthorized' });
});

it('answers 404 not_found for an unknown API path when logged in', async () => {
  const agent = await loggedInAgent(createApp(await testDeps()));
  const res = await agent.get('/api/no-such-thing');
  expect(res.status).toBe(404);
  expect(res.body).toEqual({ error: 'not_found' });
});

it('no longer answers the old money paths', async () => {
  const agent = await loggedInAgent(createApp(await testDeps()));
  for (const path of ['/api/accounts', '/api/categories', '/api/transactions', '/api/networth?currency=USD']) {
    const res = await agent.get(path);
    expect([path, res.status, res.body]).toEqual([path, 404, { error: 'not_found' }]);
  }
});

it('no longer answers /api/days/:date or /api/day-items/:id', async () => {
  const agent = await loggedInAgent(createApp(await testDeps()));
  for (const [method, path] of [
    ['get', '/api/days/2026-12-08'],
    ['put', '/api/days/2026-12-08/note'],
    ['patch', `/api/day-items/${someId}`],
    ['delete', `/api/day-items/${someId}`],
  ] as const) {
    const res = await agent[method](path).send({});
    expect([path, res.status, res.body]).toEqual([path, 404, { error: 'not_found' }]);
  }
});

it('no longer answers /api/bills, /api/spending or /api/expenses/spending', async () => {
  const agent = await loggedInAgent(createApp(await testDeps()));
  for (const [method, path] of [
    ['get', '/api/bills'],
    ['post', '/api/bills'],
    ['get', '/api/bills/checklist?month=2026-12'],
    ['patch', `/api/bills/${someId}`],
    ['post', `/api/bills/${someId}/pay`],
    ['delete', `/api/bills/${someId}/pay?month=2026-12`],
    ['get', '/api/spending?currency=USD'],
    ['get', '/api/expenses/spending?currency=USD&months=12'],
  ] as const) {
    const res = await agent[method](path).send({});
    expect([path, res.status, res.body]).toEqual([path, 404, { error: 'not_found' }]);
  }
});

it('no longer answers POST or DELETE /api/expenses/bills/:id/pay, and reads /bills/checklist as a bad bill id', async () => {
  const agent = await loggedInAgent(createApp(await testDeps()));
  for (const [method, path] of [
    ['post', `/api/expenses/bills/${someId}/pay`],
    ['delete', `/api/expenses/bills/${someId}/pay?month=2026-12`],
  ] as const) {
    const res = await agent[method](path).send({});
    expect([path, res.status, res.body]).toEqual([path, 404, { error: 'not_found' }]);
  }
  const checklist = await agent.get('/api/expenses/bills/checklist?month=2026-12');
  expect(checklist.status).toBe(400);
  expect(checklist.body.error).toBe('validation');
});

it('keeps health public', async () => {
  const res = await request(createApp(await testDeps())).get('/api/health');
  expect(res.status).toBe(200);
});

it('reads a body as JavaScript writes it: half an emoji, a byte order mark, nothing at all', async () => {
  const deps = await testDeps();
  await resetDb(deps.db);
  const agent = await loggedInAgent(createApp(deps));
  const post = (body: string) => agent.post('/api/money/tags').set('content-type', 'application/json').send(body);
  expect((await post('\ufeff{"name":"cut \\ud83d"}').expect(201)).body.name).toBe('cut \ufffd');
  expect((await post('').expect(400)).body.issues[0].path).toEqual(['name']);
  expect((await post('{').expect(400)).body).toEqual({ error: 'invalid_json' });
});

it('takes a path with a slash at the end or in capitals, and names a path’s methods to OPTIONS', async () => {
  const app = createApp(await testDeps());
  const agent = await loggedInAgent(app);
  await request(app).get('/api/Health/').expect(200);
  await request(app).get('/API/money/accounts/').expect(401);
  expect((await agent.get('/API/Goals/?kind=week&period=2026-W50').expect(200)).body).toEqual([]);
  const options = await agent.options('/api/goals').expect(200);
  expect([options.headers.allow, options.text]).toEqual(['GET, HEAD, POST', 'GET, HEAD, POST']);
  await request(app).options('/api/goals').expect(401);
  await request(app).options('/api/auth/me').expect(200);
  const wrong = await agent.delete('/api/goals').expect(404);
  expect([wrong.headers.allow, wrong.body]).toEqual([undefined, { error: 'not_found' }]);
  expect((await agent.get('/api/checklist/days/%ff').expect(400)).body).toEqual({ error: 'bad_request' });
});

it('refuses a date or a period outside the years 1900 to 2999', async () => {
  const agent = await loggedInAgent(createApp(await testDeps()));
  const paths = (year: string) => [
    `/api/checklist/days/${year}-01-01`,
    `/api/checklist/stats?kind=year&period=${year}`,
    `/api/checklist/stats?kind=week&period=${year}-W01`,
    `/api/expenses/months/${year}-01`,
    `/api/expenses/analytics?month=${year}-12&currency=AZN`,
    `/api/money/transactions?month=${year}-01`,
    `/api/goals?kind=month&period=${year}-12`,
  ];
  for (const year of ['0000', '0001', '1899', '3000', '9999'])
    for (const path of paths(year)) expect([path, (await agent.get(path)).status]).toEqual([path, 400]);
  for (const year of ['1900', '2999'])
    for (const path of paths(year)) {
      // Analytics never takes a month still to come.
      const status = year === '2999' && path.includes('analytics') ? 400 : 200;
      expect([path, (await agent.get(path)).status]).toEqual([path, status]);
    }
});
