import { randomUUID } from 'node:crypto';
import type { GoalView } from '@board/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { loggedInAgent, resetDb, testDeps, testModules } from './helpers';

type Agent = Awaited<ReturnType<typeof loggedInAgent>>;

let agent: Agent;

beforeEach(async () => {
  const deps = await testDeps();
  await resetDb(deps.db);
  agent = await loggedInAgent(createApp(deps, testModules()));
});

const WEEK = { kind: 'week', period: '2026-W50' };
const create = (body: object) => agent.post('/api/goals').send({ ...WEEK, ...body });
const list = async (query = 'kind=week&period=2026-W50') => (await agent.get(`/api/goals?${query}`)).body as GoalView[];

describe('POST and GET /api/goals', () => {
  it('creates goals at the end of their period and lists the period in order', async () => {
    const first = await create({ title: 'Run three times' });
    const second = await create({ title: 'Read a chapter' });
    expect([first.status, second.status]).toEqual([201, 201]);
    const shared = {
      id: expect.any(String),
      kind: 'week',
      period: '2026-W50',
      target: null,
      current: '0.00',
      unit: '',
      done: false,
      archived: false,
      moved: false,
      carried: false,
    };
    expect(first.body).toEqual({ ...shared, title: 'Run three times' });
    expect(await list()).toEqual([
      { ...shared, title: 'Run three times' },
      { ...shared, title: 'Read a chapter' },
    ]);
  });

  it('stores a numeric goal with decimals and its unit', async () => {
    const res = await create({
      kind: 'month',
      period: '2026-12',
      title: 'Save',
      target: '2500',
      unit: '$',
      current: '1240.5',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ target: '2500.00', unit: '$', current: '1240.50' });
    expect(await list('kind=month&period=2026-12')).toEqual([res.body]);
  });

  it('keeps Azerbaijani letters in the title', async () => {
    const res = await create({ title: '  Şəki səfərinə qənaət: ğ ı ö ü ç Ə  ' });
    expect(res.body.title).toBe('Şəki səfərinə qənaət: ğ ı ö ü ç Ə');
    expect((await list())[0]!.title).toBe('Şəki səfərinə qənaət: ğ ı ö ü ç Ə');
  });

  it('lists only the asked kind and period', async () => {
    await create({ title: 'This week' });
    await create({ kind: 'month', period: '2026-12', title: 'This month' });
    await create({ period: '2026-W51', title: 'Next week' });
    expect((await list()).map((goal) => goal.title)).toEqual(['This week']);
  });

  it('answers the stored goal when the same id is posted again, and 409 id_conflict for another body', async () => {
    const body = { id: randomUUID(), title: 'Save', target: '2500', unit: '$', current: '1240.5' };
    const first = await create(body);
    expect(first.status).toBe(201);
    const again = await create({ ...body, current: '1240.50', target: '2500.00' });
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    const other = await create({ ...body, title: 'Save more' });
    expect([other.status, other.body.error]).toEqual([409, 'id_conflict']);
    expect(await list()).toHaveLength(1);
  });

  const long = 'x'.repeat(121);
  it.each([
    ['a negative target', { title: 'A', target: '-5' }],
    ['a target of a billion', { title: 'A', target: '1000000000' }],
    ['a target with three decimals', { title: 'A', target: '1.234' }],
    ['a zero target', { title: 'A', target: '0' }],
    ['a unit without a target', { title: 'A', unit: 'km' }],
    ['an empty title', { title: '' }],
    ['a 121-character title', { title: long }],
    ['a week 53 that does not exist', { title: 'A', period: '2027-W53' }],
    ['a month on a week', { title: 'A', period: '2026-12' }],
    ['the day kind', { title: 'A', kind: 'day', period: '2026-12-08' }],
  ])('rejects %s', async (_name, body) => {
    const res = await create(body);
    expect([res.status, res.body.error]).toEqual([400, 'validation']);
    expect(await list()).toEqual([]);
  });

  it.each([
    ['no query', ''],
    ['no period', 'kind=week'],
    ['no kind', 'period=2026-W50'],
    ['a period of another kind', 'kind=week&period=2026-12'],
    ['the day kind', 'kind=day&period=2026-12-08'],
  ])('answers 400 for a list with %s', async (_name, query) => {
    const res = await agent.get(`/api/goals?${query}`);
    expect([res.status, res.body.error]).toEqual([400, 'validation']);
  });

  it('answers 401 without a session', async () => {
    const anonymous = request(createApp(await testDeps(), testModules()));
    expect((await anonymous.get('/api/goals?kind=week&period=2026-W50')).status).toBe(401);
    expect((await anonymous.post('/api/goals').send({ ...WEEK, title: 'A' })).status).toBe(401);
  });
});
