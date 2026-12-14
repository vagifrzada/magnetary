import { randomUUID } from 'node:crypto';
import type { TemplateDetailView, TemplateItemView, TemplateView } from '@magnetary/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { fixedClock, type FixedClock } from '../src/clock';
import { addTemplate, itemsOn, MORNING, WEEKEND } from './checklist-helpers';
import { loggedInAgent, resetDb, TEST_TODAY, testDeps, testModules } from './helpers';

type Agent = Awaited<ReturnType<typeof loggedInAgent>>;

const DAY = 24 * 60 * 60 * 1000;
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

let clock: FixedClock;
let agent: Agent;

beforeEach(async () => {
  clock = fixedClock(TEST_TODAY);
  const deps = await testDeps({ clock });
  await resetDb(deps.db);
  agent = await loggedInAgent(createApp(deps, testModules()));
});

const patch = (id: string, body: object) => agent.patch(`/api/checklist/templates/${id}`).send(body);
const detail = async (id: string) => (await agent.get(`/api/checklist/templates/${id}`)).body as TemplateDetailView;
const texts = (template: TemplateDetailView) => template.items.map((item) => item.text);

describe('POST /api/checklist/templates', () => {
  it('creates a template that is on from today, with its items in order', async () => {
    const res = await agent.post('/api/checklist/templates').send(MORNING);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      name: 'Morning routine',
      schedule: { kind: 'daily' },
      on: true,
      activeFrom: '2026-12-08',
      archived: false,
      itemCount: 2,
      items: [
        { id: expect.any(String), text: 'Stretch', activeFrom: '2026-12-08', archived: false },
        { id: expect.any(String), text: 'Water the plants', activeFrom: '2026-12-08', archived: false },
      ],
    });
    expect(await detail(res.body.id)).toEqual(res.body);
  });

  it('rejects a bad name, schedule or item', async () => {
    const bad: object[] = [
      { ...MORNING, name: '' },
      { ...MORNING, name: 'x'.repeat(61) },
      { ...MORNING, schedule: { kind: 'days', days: [] } },
      { ...MORNING, schedule: { kind: 'monthly', day: 1 } },
      { ...MORNING, items: [''] },
      { ...MORNING, items: ['x'.repeat(201)] },
      { ...MORNING, color: 'red' },
    ];
    for (const body of bad) {
      const res = await agent.post('/api/checklist/templates').send(body);
      expect([JSON.stringify(body), res.status, res.body.error]).toEqual([JSON.stringify(body), 400, 'validation']);
    }
    expect((await agent.get('/api/checklist/templates?all=1')).body).toEqual([]);
  });
});

describe('POST /api/checklist/templates with a client id', () => {
  const create = (body: object) => agent.post('/api/checklist/templates').send(body);
  const count = async () => ((await agent.get('/api/checklist/templates?all=1')).body as TemplateView[]).length;

  it('creates the template under that id', async () => {
    const id = randomUUID();
    const res = await create({ ...MORNING, id });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe(id);
  });

  it('answers the stored template when the same id and body come again', async () => {
    const body = { ...MORNING, id: randomUUID() };
    const first = await create(body);
    const second = await create(body);
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(second.body).toEqual(first.body);
    expect(await count()).toBe(1);
  });

  it('answers the stored template again after it was archived', async () => {
    const body = { ...MORNING, id: randomUUID() };
    await create(body);
    await patch(body.id, { archived: true });
    const again = await create(body);
    expect([again.status, again.body]).toMatchObject([200, { id: body.id, archived: true }]);
  });

  it('creates one template when the same id is posted twice at the same time', async () => {
    const body = { ...MORNING, id: randomUUID() };
    const [a, b] = await Promise.all([create(body), create(body)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(b.body).toEqual(a.body);
    expect(await count()).toBe(1);
    expect(texts(await detail(body.id))).toEqual(['Stretch', 'Water the plants']);
  });

  it.each([
    ['another name', { name: 'Evenings' }],
    ['another schedule', { schedule: { kind: 'weekdays' } }],
    ['other items', { items: ['Stretch'] }],
    ['the items in another order', { items: ['Water the plants', 'Stretch'] }],
  ])('answers 409 id_conflict and changes nothing when the same id comes with %s', async (_name, change) => {
    const body = { ...MORNING, id: randomUUID() };
    const first = await create(body);
    const res = await create({ ...body, ...change });
    expect([res.status, res.body]).toEqual([409, { error: 'id_conflict' }]);
    expect(await detail(body.id)).toEqual(first.body);
    expect(await count()).toBe(1);
  });

  it('rejects an id that is not a uuid', async () => {
    const res = await create({ ...MORNING, id: 'nope' });
    expect([res.status, res.body.error]).toEqual([400, 'validation']);
  });
});

describe('GET /api/checklist/templates', () => {
  it('lists templates oldest first and hides archived ones unless all=1', async () => {
    const morning = await addTemplate(agent);
    const weekend = await addTemplate(agent, WEEKEND);
    await patch(morning.id, { archived: true });

    const live = await agent.get('/api/checklist/templates');
    expect(live.status).toBe(200);
    expect((live.body as TemplateView[]).map((template) => template.name)).toEqual(['Weekend chores']);
    expect(live.body[0]).toEqual({
      id: weekend.id,
      name: 'Weekend chores',
      schedule: { kind: 'weekends' },
      on: true,
      activeFrom: '2026-12-08',
      archived: false,
      itemCount: 1,
    });

    const all = (await agent.get('/api/checklist/templates?all=1')).body as TemplateView[];
    expect(all.map((template) => [template.name, template.archived])).toEqual([
      ['Morning routine', true],
      ['Weekend chores', false],
    ]);
  });

  it('counts the items that are left after a delete', async () => {
    const morning = await addTemplate(agent);
    await agent.delete(`/api/checklist/template-items/${morning.items[0]!.id}`);
    const [view] = (await agent.get('/api/checklist/templates')).body as TemplateView[];
    expect(view!.itemCount).toBe(1);
    expect(view).not.toHaveProperty('items');
  });

  it('rejects an unknown all value', async () => {
    expect((await agent.get('/api/checklist/templates?all=2')).status).toBe(400);
  });
});

describe('PATCH /api/checklist/templates/:id', () => {
  it('switches off to activeFrom null and on again from tomorrow, keeping the start when already on', async () => {
    const { id } = await addTemplate(agent);

    const off = await patch(id, { on: false });
    expect(off.status).toBe(200);
    expect(off.body).toMatchObject({ on: false, activeFrom: null });

    const on = await patch(id, { on: true });
    expect(on.body).toMatchObject({ on: true, activeFrom: '2026-12-09' });

    clock.advance(DAY);
    const again = await patch(id, { on: true });
    expect(again.body).toMatchObject({ on: true, activeFrom: '2026-12-09' });
  });

  it('moves the start to tomorrow when the schedule changes, not when the name does', async () => {
    const { id } = await addTemplate(agent);
    expect((await patch(id, { name: 'Mornings' })).body).toMatchObject({ name: 'Mornings', activeFrom: '2026-12-08' });

    const changed = await patch(id, { schedule: { kind: 'days', days: [1, 3] } });
    expect(changed.body).toMatchObject({
      schedule: { kind: 'days', days: [1, 3] },
      on: true,
      activeFrom: '2026-12-09',
    });

    clock.advance(2 * DAY);
    const later = await patch(id, { schedule: { kind: 'weekdays' } });
    expect(later.body).toMatchObject({ activeFrom: '2026-12-11' });
  });

  it('keeps the start when the schedule is sent unchanged', async () => {
    const { id } = await addTemplate(agent, { ...MORNING, schedule: { kind: 'days', days: [1, 3] } });
    const res = await patch(id, { name: 'Mornings', schedule: { kind: 'days', days: [1, 3] } });
    expect(res.body).toMatchObject({ name: 'Mornings', activeFrom: '2026-12-08' });
  });

  it('keeps a switched-off template off when its schedule changes', async () => {
    const { id } = await addTemplate(agent);
    await patch(id, { on: false });
    const res = await patch(id, { schedule: { kind: 'weekends' } });
    expect(res.body).toMatchObject({ schedule: { kind: 'weekends' }, on: false, activeFrom: null });
  });

  it('archives keeping the switch, and a restored template that was on starts tomorrow at the earliest', async () => {
    const { id } = await addTemplate(agent);
    const archived = await patch(id, { archived: true });
    expect(archived.status).toBe(200);
    expect(archived.body).toMatchObject({ archived: true, on: true, activeFrom: '2026-12-08' });

    const restored = await patch(id, { archived: false });
    expect(restored.body).toMatchObject({ archived: false, on: true, activeFrom: '2026-12-09' });

    await patch(id, { on: false });
    await patch(id, { archived: true });
    const restoredOff = await patch(id, { archived: false });
    expect(restoredOff.body).toMatchObject({ archived: false, on: false, activeFrom: null });
  });

  it('does not move the start when a live template is patched with archived false', async () => {
    const { id } = await addTemplate(agent);
    expect((await patch(id, { archived: false })).body).toMatchObject({ archived: false, activeFrom: '2026-12-08' });
  });

  it('refuses changes to an archived template except restoring it', async () => {
    const { id, items } = await addTemplate(agent);
    await patch(id, { archived: true });

    for (const res of [
      await patch(id, { name: 'Mornings' }),
      await patch(id, { archived: true }),
      await agent.post(`/api/checklist/templates/${id}/items`).send({ text: 'Read' }),
      await agent.patch(`/api/checklist/template-items/${items[0]!.id}`).send({ text: 'Stretch more' }),
    ]) {
      expect([res.status, res.body]).toEqual([409, { error: 'template_archived' }]);
    }

    const restored = await patch(id, { archived: false, name: 'Mornings' });
    expect(restored.status).toBe(200);
    expect(restored.body).toMatchObject({ name: 'Mornings', archived: false });
    expect(texts(await detail(id))).toEqual(['Stretch', 'Water the plants']);
  });

  it('rejects an empty or unknown change', async () => {
    const { id } = await addTemplate(agent);
    expect((await patch(id, { name: '' })).status).toBe(400);
    expect((await patch(id, { items: [] })).status).toBe(400);
    expect((await patch(id, {})).status).toBe(200);
  });
});

describe('template items', () => {
  it('adds an item last, starting tomorrow', async () => {
    const { id } = await addTemplate(agent);
    const res = await agent.post(`/api/checklist/templates/${id}/items`).send({ text: 'Read' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(String), text: 'Read', activeFrom: '2026-12-09', archived: false });

    const after = await detail(id);
    expect(texts(after)).toEqual(['Stretch', 'Water the plants', 'Read']);
    expect(after.itemCount).toBe(3);
  });

  it('rejects an empty or unknown item field', async () => {
    const { id } = await addTemplate(agent);
    expect((await agent.post(`/api/checklist/templates/${id}/items`).send({ text: ' ' })).status).toBe(400);
    expect((await agent.post(`/api/checklist/templates/${id}/items`).send({ text: 'a', extra: 1 })).status).toBe(400);
  });

  it('deletes an item: today keeps its to-do, and the days not stored yet never get it', async () => {
    const { id, items } = await addTemplate(agent);
    const [stretch, water] = items as [TemplateItemView, TemplateItemView];

    const res = await agent.delete(`/api/checklist/template-items/${stretch.id}`);
    expect(res.status).toBe(204);
    expect(texts(await detail(id))).toEqual(['Water the plants']);
    expect((await detail(id)).itemCount).toBe(1);
    // Today was stored before the delete; its to-do keeps its link, so it is still a template's to-do, not carried on.
    expect((await itemsOn(agent, TEST_TODAY)).map((item) => [item.text, item.templateItemId])).toEqual([
      ['Stretch', stretch.id],
      ['Water the plants', water.id],
    ]);
    expect((await itemsOn(agent, '2026-12-09')).map((item) => item.text)).toEqual(['Water the plants']);
    expect((await agent.delete(`/api/checklist/template-items/${stretch.id}`)).status).toBe(404);
    expect((await agent.patch(`/api/checklist/template-items/${stretch.id}`).send({ text: 'x' })).status).toBe(404);
  });

  it('refuses archiving an item: only a whole template is archived', async () => {
    const { items } = await addTemplate(agent);
    expect((await agent.patch(`/api/checklist/template-items/${items[0]!.id}`).send({ archived: true })).status).toBe(
      400,
    );
  });

  it('changes the text without moving the item or its start', async () => {
    const { id, items } = await addTemplate(agent);
    const res = await agent.patch(`/api/checklist/template-items/${items[0]!.id}`).send({ text: 'Stretch more' });
    expect(res.body).toEqual({ id: items[0]!.id, text: 'Stretch more', activeFrom: '2026-12-08', archived: false });
    expect(texts(await detail(id))).toEqual(['Stretch more', 'Water the plants']);
  });
});

describe('DELETE /api/checklist/templates/:id', () => {
  it('deletes the template, archived or not; stored days keep their to-dos and later ones get none', async () => {
    const morning = await addTemplate(agent);
    const res = await agent.delete(`/api/checklist/templates/${morning.id}`);
    expect(res.status).toBe(204);
    expect((await agent.get(`/api/checklist/templates/${morning.id}`)).status).toBe(404);
    expect((await agent.get('/api/checklist/templates?all=1')).body).toEqual([]);
    expect((await itemsOn(agent, TEST_TODAY)).map((item) => item.text)).toEqual(['Stretch', 'Water the plants']);
    expect(await itemsOn(agent, '2026-12-09')).toEqual([]);
    expect((await agent.delete(`/api/checklist/templates/${morning.id}`)).status).toBe(404);
    expect((await agent.post(`/api/checklist/days/${TEST_TODAY}/fill`).send({ templateId: morning.id })).status).toBe(
      404,
    );

    const weekend = await addTemplate(agent, WEEKEND);
    await agent.patch(`/api/checklist/templates/${weekend.id}`).send({ archived: true });
    expect((await agent.delete(`/api/checklist/templates/${weekend.id}`)).status).toBe(204);
  });
});

describe('POST /api/checklist/templates/:id/items with a client id', () => {
  const add = (templateId: string, body: object) =>
    agent.post(`/api/checklist/templates/${templateId}/items`).send(body);

  it('adds the item under that id', async () => {
    const { id } = await addTemplate(agent);
    const itemId = randomUUID();
    const res = await add(id, { id: itemId, text: 'Read' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: itemId, text: 'Read', activeFrom: '2026-12-09', archived: false });
  });

  it('answers the stored item when the same id and body come again', async () => {
    const { id } = await addTemplate(agent);
    const body = { id: randomUUID(), text: 'Read' };
    const first = await add(id, body);
    const second = await add(id, body);
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(second.body).toEqual(first.body);
    expect(texts(await detail(id))).toEqual(['Stretch', 'Water the plants', 'Read']);
  });

  it('answers the stored item again after its template was archived', async () => {
    const { id } = await addTemplate(agent);
    const body = { id: randomUUID(), text: 'Read' };
    await add(id, body);
    await patch(id, { archived: true });
    expect((await add(id, body)).status).toBe(200);
  });

  it('adds one item when the same id is posted twice at the same time', async () => {
    const { id } = await addTemplate(agent);
    const body = { id: randomUUID(), text: 'Read' };
    const [a, b] = await Promise.all([add(id, body), add(id, body)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(texts(await detail(id))).toEqual(['Stretch', 'Water the plants', 'Read']);
  });

  it('answers 409 id_conflict and changes nothing when the same id comes with another text or another template', async () => {
    const { id } = await addTemplate(agent);
    const other = await addTemplate(agent, WEEKEND);
    const body = { id: randomUUID(), text: 'Read' };
    await add(id, body);

    for (const res of [await add(id, { ...body, text: 'Write' }), await add(other.id, body)]) {
      expect([res.status, res.body]).toEqual([409, { error: 'id_conflict' }]);
    }
    expect(texts(await detail(id))).toEqual(['Stretch', 'Water the plants', 'Read']);
    expect(texts(await detail(other.id))).toEqual(['Laundry']);
  });

  it('treats an existing item’s id as a repeat when the text matches and as a conflict when it does not', async () => {
    const { id, items } = await addTemplate(agent);
    const res = await add(id, { id: items[0]!.id, text: 'Stretch' });
    expect(res.status).toBe(200);
    const clash = await add(id, { id: items[0]!.id, text: 'Other' });
    expect([clash.status, clash.body]).toEqual([409, { error: 'id_conflict' }]);
  });

  it('rejects an id that is not a uuid', async () => {
    const { id } = await addTemplate(agent);
    expect((await add(id, { id: 'nope', text: 'Read' })).status).toBe(400);
  });
});

describe('POST /api/checklist/templates/:id/reorder', () => {
  it('reorders the active items and refuses a list that misses, repeats or adds one', async () => {
    const { id, items } = await addTemplate(agent, { ...MORNING, items: ['A', 'B', 'C', 'D'] });
    const [a, b, c, d] = items.map((item) => item.id) as [string, string, string, string];
    await agent.delete(`/api/checklist/template-items/${d}`);
    const other = await addTemplate(agent, WEEKEND);

    const reorder = (ids: string[]) => agent.post(`/api/checklist/templates/${id}/reorder`).send({ ids });
    for (const ids of [[a, b], [a, a, b, c], [a, b, c, d], [a, b, c, other.items[0]!.id], [a, b, c, MISSING_ID], []]) {
      const res = await reorder(ids);
      expect([ids.length, res.status, res.body]).toEqual([ids.length, 400, { error: 'invalid_reorder' }]);
    }
    expect(texts(await detail(id))).toEqual(['A', 'B', 'C']);

    const ok = await reorder([c, a, b]);
    expect(ok.status).toBe(204);
    expect(texts(await detail(id))).toEqual(['C', 'A', 'B']);
  });

  it('refuses an archived template', async () => {
    const { id, items } = await addTemplate(agent);
    await patch(id, { archived: true });
    const res = await agent
      .post(`/api/checklist/templates/${id}/reorder`)
      .send({ ids: items.map((i) => i.id).reverse() });
    expect([res.status, res.body]).toEqual([409, { error: 'template_archived' }]);
    expect(texts(await detail(id))).toEqual(['Stretch', 'Water the plants']);
  });

  it('rejects a body that is not a list of ids', async () => {
    const { id } = await addTemplate(agent);
    expect((await agent.post(`/api/checklist/templates/${id}/reorder`).send({ ids: ['x'] })).status).toBe(400);
    expect((await agent.post(`/api/checklist/templates/${id}/reorder`).send({})).status).toBe(400);
  });
});

describe('unknown and malformed ids', () => {
  it('answers 404 for an unknown template or item and 400 for a malformed id', async () => {
    const calls: [method: 'get' | 'patch' | 'post', path: string, body?: object][] = [
      ['get', `/api/checklist/templates/${MISSING_ID}`],
      ['patch', `/api/checklist/templates/${MISSING_ID}`, { name: 'x' }],
      ['post', `/api/checklist/templates/${MISSING_ID}/items`, { text: 'x' }],
      ['patch', `/api/checklist/template-items/${MISSING_ID}`, { text: 'x' }],
      ['post', `/api/checklist/templates/${MISSING_ID}/reorder`, { ids: [] }],
    ];
    for (const [method, path, body] of calls) {
      const res = await agent[method](path).send(body ?? {});
      expect([method, path, res.status, res.body]).toEqual([method, path, 404, { error: 'not_found' }]);
    }

    for (const [method, path, body] of calls) {
      const res = await agent[method](path.replace(MISSING_ID, 'nope')).send(body ?? {});
      expect([method, path, res.status, res.body.error]).toEqual([method, path, 400, 'validation']);
    }
  });
});

describe('a template that does not repeat', () => {
  it('never fills a day on its own, but fills one by hand', async () => {
    const created = await addTemplate(agent, { name: 'Trip packing', schedule: { kind: 'none' }, items: ['Passport'] });
    expect(created.schedule).toEqual({ kind: 'none' });
    expect(await itemsOn(agent, '2026-12-08')).toEqual([]);
    expect(await itemsOn(agent, '2026-12-09')).toEqual([]);

    const filled = await agent.post('/api/checklist/days/2026-12-09/fill').send({ templateId: created.id });
    expect(filled.status).toBe(200);
    expect((await itemsOn(agent, '2026-12-09')).map((item) => item.text)).toEqual(['Passport']);
  });

  it('can be switched to repeat and back', async () => {
    const { id } = await addTemplate(agent);
    expect((await patch(id, { schedule: { kind: 'none' } })).body.schedule).toEqual({ kind: 'none' });
    expect((await patch(id, { schedule: { kind: 'daily' } })).body.schedule).toEqual({ kind: 'daily' });
  });
});
