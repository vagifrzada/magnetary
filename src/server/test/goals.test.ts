import { randomUUID } from 'node:crypto';
import type { GoalView } from '@magnetary/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { goals } from '../src/modules/goals/schema';
import { loggedInAgent, resetDb, testDeps, testModules } from './helpers';

type Agent = Awaited<ReturnType<typeof loggedInAgent>>;

let agent: Agent;
let db: Awaited<ReturnType<typeof testDeps>>['db'];

beforeEach(async () => {
  const deps = await testDeps();
  db = deps.db;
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

  it.each([
    ['kind', { kind: 'month', period: '2026-12' }],
    ['period', { period: '2026-W51' }],
    ['target', { target: '2600' }],
    ['a missing target', { target: null, unit: undefined, current: undefined }],
    ['unit', { unit: '€' }],
    ['current', { current: '1' }],
  ])('answers 409 id_conflict when the same id is posted with another %s', async (_name, change) => {
    const body = { id: randomUUID(), title: 'Save', target: '2500', unit: '$', current: '1240.5' };
    expect((await create(body)).status).toBe(201);
    const other = await create({ ...body, ...change });
    expect([other.status, other.body.error]).toEqual([409, 'id_conflict']);
  });

  it('answers 409 id_conflict when a goal stored without a target is posted again with one', async () => {
    const body = { id: randomUUID(), title: 'Run' };
    expect((await create(body)).status).toBe(201);
    const other = await create({ ...body, target: '5' });
    expect([other.status, other.body.error]).toEqual([409, 'id_conflict']);
  });

  it('refuses a so-far number of 0 without a target: 400 on current', async () => {
    const res = await create({ title: 'A', current: '0' });
    expect([res.status, res.body.error]).toEqual([400, 'validation']);
    expect(res.body.issues).toEqual([expect.objectContaining({ path: ['current'], message: 'Add a target first.' })]);
  });

  it('numbers positions per kind and period: 0 then 1 in a period, however many goals sit elsewhere', async () => {
    await create({ period: '2026-W51', title: 'Elsewhere 1' });
    await create({ period: '2026-W51', title: 'Elsewhere 2' });
    await create({ kind: 'month', period: '2026-12', title: 'Month' });
    const first = await create({ title: 'First' });
    const second = await create({ title: 'Second' });
    const rows = await db.select().from(goals);
    const position = (id: string) => rows.find((row) => row.id === id)?.position;
    expect([position(first.body.id), position(second.body.id)]).toEqual([0, 1]);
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

const patch = (id: string, body: object) => agent.patch(`/api/goals/${id}`).send(body);
const ids = (goalList: GoalView[]) => goalList.map((goal) => goal.id);
const titles = (goalList: GoalView[]) => goalList.map((goal) => goal.title);
const positions = async () => (await db.select().from(goals)).map((row) => [row.title, row.position]);

describe('PATCH /api/goals/:id', () => {
  it('edits the title, target, unit and so far', async () => {
    const { body: goal } = await create({ title: 'Save', target: '2500', unit: '$', current: '100' });
    const res = await patch(goal.id, { title: ' Save more ', target: '3000.5', unit: '€', current: '250.25' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ...goal, title: 'Save more', target: '3000.50', unit: '€', current: '250.25' });
    expect(await list()).toEqual([res.body]);
  });

  it('clears the unit and so far along with the target', async () => {
    const { body: goal } = await create({ title: 'Save', target: '2500', unit: '$', current: '100' });
    const res = await patch(goal.id, { target: null });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ target: null, unit: '', current: '0.00' });
  });

  it.each([
    ['a unit', false, { unit: 'km' }],
    ['so far', false, { current: '1' }],
    ['a so far of 0', false, { current: '0' }],
    ['a unit with a cleared target', true, { target: null, unit: 'km' }],
    ['so far with a cleared target', true, { target: null, current: '2' }],
  ])('refuses %s on a goal without a target: 400 goal_has_no_target', async (_name, hasTarget, body) => {
    const { body: goal } = await create(hasTarget ? { title: 'A', target: '5', unit: 'km' } : { title: 'A' });
    const res = await patch(goal.id, body);
    expect([res.status, res.body.error]).toEqual([400, 'goal_has_no_target']);
    expect(await list()).toEqual([goal]);
  });

  it('lets a goal without a target be edited otherwise, and an empty unit be sent', async () => {
    const { body: goal } = await create({ title: 'A' });
    const res = await patch(goal.id, { title: 'B', unit: '' });
    expect([res.status, res.body.title]).toEqual([200, 'B']);
  });

  it('ticks and unticks a goal', async () => {
    const { body: goal } = await create({ title: 'A' });
    expect((await patch(goal.id, { done: true })).body.done).toBe(true);
    expect((await list())[0]!.done).toBe(true);
    expect((await patch(goal.id, { done: false })).body.done).toBe(false);
  });

  it('ticks a goal when progress reaches its target, and leaves the tick alone otherwise', async () => {
    const { body: goal } = await create({ title: 'Run', target: '4', unit: 'km', current: '3' });
    const done = async (body: object) => (await patch(goal.id, body)).body.done;
    expect(await done({ current: '4' })).toBe(true);
    expect(await done({ done: false })).toBe(false);
    expect(await done({ current: '4.5' })).toBe(false);
    expect(await done({ current: '2' })).toBe(false);
    expect(await done({ current: '3.99' })).toBe(false);
    expect(await done({ current: '4' })).toBe(true);
  });

  it('does not tick on progress when the patch says done itself', async () => {
    const { body: goal } = await create({ title: 'Run', target: '4', current: '2' });
    const res = await patch(goal.id, { current: '5', done: false });
    expect([res.body.current, res.body.done]).toEqual(['5.00', false]);
  });

  it('does not tick a goal without a target, or an edit that leaves progress unchanged', async () => {
    const { body: goal } = await create({ title: 'Run', target: '4', current: '4' });
    expect((await patch(goal.id, { title: 'Run more' })).body.done).toBe(false);
    expect((await patch(goal.id, { current: '4' })).body.done).toBe(false);
  });

  it('refuses a kind or a period in a patch: 400 validation', async () => {
    const { body: goal } = await create({ title: 'A' });
    for (const body of [{ kind: 'month' }, { period: '2026-W51' }, { title: 'B', kind: 'week' }]) {
      const res = await patch(goal.id, body);
      expect([res.status, res.body.error]).toEqual([400, 'validation']);
    }
    expect(await list()).toEqual([goal]);
  });

  it.each([
    ['an empty patch', {}],
    ['a zero target', { target: '0' }],
    ['an empty title', { title: '' }],
    ['a so-far number with three decimals', { current: '1.234' }],
  ])('refuses %s: 400 validation', async (_name, body) => {
    const { body: goal } = await create({ title: 'A', target: '5' });
    const res = await patch(goal.id, body);
    expect([res.status, res.body.error]).toEqual([400, 'validation']);
  });

  it('archives a goal: gone from the list, listed with all=1 as archived', async () => {
    const { body: goal } = await create({ title: 'A' });
    await create({ title: 'B' });
    const res = await patch(goal.id, { archived: true });
    expect([res.status, res.body.archived]).toEqual([200, true]);
    expect(titles(await list())).toEqual(['B']);
    const all = await list('kind=week&period=2026-W50&all=1');
    expect(all.map((g) => [g.title, g.archived])).toEqual([
      ['A', true],
      ['B', false],
    ]);
  });

  it('answers 200 unchanged to a repeated archive, and to a restore of a goal that is not archived', async () => {
    const { body: first } = await create({ title: 'A' });
    const { body: second } = await create({ title: 'B' });
    const restored = await patch(first.id, { archived: false });
    expect([restored.status, restored.body]).toEqual([200, first]);
    expect(titles(await list())).toEqual(['A', 'B']);
    expect(await positions()).toEqual([
      ['A', 0],
      ['B', 1],
    ]);

    const archived = await patch(second.id, { archived: true });
    const again = await patch(second.id, { archived: true });
    expect([again.status, again.body]).toEqual([200, archived.body]);
  });

  it.each([
    ['a new title', { title: 'B' }],
    ['a tick', { done: true }],
    ['progress', { current: '1' }],
    ['a restore with a title', { archived: false, title: 'B' }],
    ['an archive with a title', { archived: true, title: 'B' }],
    ['a restore with a tick', { archived: false, done: true }],
  ])('refuses %s on an archived goal: 409 goal_archived', async (_name, body) => {
    const { body: goal } = await create({ title: 'A', target: '5' });
    await patch(goal.id, { archived: true });
    const res = await patch(goal.id, body);
    expect([res.status, res.body.error]).toEqual([409, 'goal_archived']);
    const [stored] = await list('kind=week&period=2026-W50&all=1');
    expect(stored).toMatchObject({ title: 'A', done: false, archived: true });
  });

  it('restores a goal to the end of its period', async () => {
    const { body: first } = await create({ title: 'A' });
    await create({ title: 'B' });
    await create({ title: 'C' });
    await patch(first.id, { archived: true });
    const res = await patch(first.id, { archived: false });
    expect([res.status, res.body.archived]).toEqual([200, false]);
    expect(titles(await list())).toEqual(['B', 'C', 'A']);
    expect(titles(await list('kind=week&period=2026-W50&all=1'))).toEqual(['B', 'C', 'A']);
  });

  it('answers 404 not_found for an unknown goal on PATCH and on move', async () => {
    const unknown = randomUUID();
    const edited = await patch(unknown, { title: 'A' });
    expect([edited.status, edited.body.error]).toEqual([404, 'not_found']);
    const moved = await agent.post(`/api/goals/${unknown}/move`);
    expect([moved.status, moved.body.error]).toEqual([404, 'not_found']);
  });
});

describe('POST /api/goals/reorder', () => {
  const reorder = (order: string[], period = WEEK.period) =>
    agent.post('/api/goals/reorder').send({ kind: WEEK.kind, period, ids: order });

  it('saves a new order for the period’s goals', async () => {
    const a = (await create({ title: 'A' })).body;
    const b = (await create({ title: 'B' })).body;
    const c = (await create({ title: 'C' })).body;
    const other = (await create({ period: '2026-W51', title: 'Other' })).body;
    const res = await reorder([c.id, a.id, b.id]);
    expect([res.status, res.text]).toEqual([204, '']);
    expect(titles(await list())).toEqual(['C', 'A', 'B']);
    expect(await positions()).toEqual(
      expect.arrayContaining([
        ['C', 0],
        ['A', 1],
        ['B', 2],
        ['Other', 0],
      ]),
    );
    expect(ids(await list('kind=week&period=2026-W51'))).toEqual([other.id]);
  });

  it.each([
    ['an id left out', (g: Record<string, string>) => [g.a, g.b]],
    ['an id twice', (g: Record<string, string>) => [g.a, g.a, g.b]],
    ['an id twice on top of all of them', (g: Record<string, string>) => [g.a, g.b, g.c, g.c]],
    ['another period’s goal', (g: Record<string, string>) => [g.a, g.b, g.other]],
    ['another period’s goal on top of all of them', (g: Record<string, string>) => [g.a, g.b, g.c, g.other]],
    ['an archived goal', (g: Record<string, string>) => [g.a, g.b, g.c, g.archived]],
    ['an unknown id', (g: Record<string, string>) => [g.a, g.b, randomUUID()]],
    ['no ids', () => []],
  ])('refuses %s: 400 invalid_reorder, and keeps the order', async (_name, pick) => {
    const g = {
      a: (await create({ title: 'A' })).body.id,
      b: (await create({ title: 'B' })).body.id,
      c: (await create({ title: 'C' })).body.id,
      archived: (await create({ title: 'D' })).body.id,
      other: (await create({ period: '2026-W51', title: 'Other' })).body.id,
    };
    await patch(g.archived, { archived: true });
    const res = await reorder(pick(g));
    expect([res.status, res.body.error]).toEqual([400, 'invalid_reorder']);
    expect(titles(await list())).toEqual(['A', 'B', 'C']);
  });

  it('refuses a period that does not match its kind: 400 validation', async () => {
    const res = await reorder([], '2026-12');
    expect([res.status, res.body.error]).toEqual([400, 'validation']);
  });
});

describe('POST /api/goals/:id/move', () => {
  const move = (id: string) => agent.post(`/api/goals/${id}/move`);
  const nextWeek = () => list('kind=week&period=2026-W51');

  it('moves an unfinished goal: a copy at the end of the next week with its title, target, unit and so far, and the original kept and marked moved', async () => {
    const { body: goal } = await create({ title: 'Run', target: '4', unit: 'km', current: '2' });
    const { body: existing } = await create({ period: '2026-W51', title: 'Already there' });
    const res = await move(goal.id);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      kind: 'week',
      period: '2026-W51',
      title: 'Run',
      target: '4.00',
      unit: 'km',
      current: '2.00',
      done: false,
      archived: false,
      moved: false,
      carried: true,
    });
    expect(res.body.id).not.toBe(goal.id);
    expect(await nextWeek()).toEqual([existing, res.body]);
    expect(await list()).toEqual([{ ...goal, moved: true }]);
  });

  it('copies a goal without a target', async () => {
    const { body: goal } = await create({ title: 'Call mum' });
    const res = await move(goal.id);
    expect(res.body).toMatchObject({ title: 'Call mum', target: null, unit: '', current: '0.00', carried: true });
  });

  it.each([
    ['week', '2026-W52', '2026-W53'],
    ['week', '2026-W53', '2027-W01'],
    ['month', '2026-12', '2027-01'],
    ['year', '2026', '2027'],
  ])('moves a %s goal from %s to %s', async (kind, from, to) => {
    const { body: goal } = await create({ kind, period: from, title: 'A' });
    const res = await move(goal.id);
    expect([res.status, res.body.kind, res.body.period]).toEqual([201, kind, to]);
    expect((await list(`kind=${kind}&period=${to}`)).map((g) => g.id)).toEqual([res.body.id]);
  });

  it('answers the same copy when a goal is moved again', async () => {
    const { body: goal } = await create({ title: 'A' });
    const first = await move(goal.id);
    const again = await move(goal.id);
    expect([first.status, again.status]).toEqual([201, 200]);
    expect(again.body).toEqual(first.body);
    expect(ids(await nextWeek())).toEqual([first.body.id]);
  });

  it('answers the copy where it lives when it was archived, and does not make another', async () => {
    const { body: goal } = await create({ title: 'A' });
    const first = await move(goal.id);
    await patch(first.body.id, { archived: true });
    const again = await move(goal.id);
    expect([again.status, again.body.id, again.body.archived]).toEqual([200, first.body.id, true]);
    expect(await nextWeek()).toEqual([]);
    expect(ids(await list('kind=week&period=2026-W51&all=1'))).toEqual([first.body.id]);
  });

  it('makes one copy when two requests move the same goal at once', async () => {
    const { body: goal } = await create({ title: 'A' });
    const [one, two] = await Promise.all([move(goal.id), move(goal.id)]);
    expect([one.status, two.status].sort()).toEqual([200, 201]);
    expect(one.body.id).toBe(two.body.id);
    expect(await nextWeek()).toHaveLength(1);
  });

  it('refuses to move a ticked goal (409 goal_done) or an archived one (409 goal_archived)', async () => {
    const ticked = (await create({ title: 'A' })).body;
    const archived = (await create({ title: 'B' })).body;
    await patch(ticked.id, { done: true });
    await patch(archived.id, { archived: true });
    const done = await move(ticked.id);
    const gone = await move(archived.id);
    expect([done.status, done.body.error]).toEqual([409, 'goal_done']);
    expect([gone.status, gone.body.error]).toEqual([409, 'goal_archived']);
    expect(await nextWeek()).toEqual([]);
  });

  it('answers 401 without a session', async () => {
    const anonymous = request(createApp(await testDeps(), testModules()));
    const id = randomUUID();
    expect((await anonymous.patch(`/api/goals/${id}`).send({ title: 'A' })).status).toBe(401);
    expect((await anonymous.post(`/api/goals/${id}/move`)).status).toBe(401);
    expect((await anonymous.post('/api/goals/reorder').send({ ...WEEK, ids: [] })).status).toBe(401);
  });
});
