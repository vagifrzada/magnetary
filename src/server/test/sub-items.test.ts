import type { DayItemView, TemplateCreate } from '@magnetary/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { fixedClock } from '../src/clock';
import { addTemplate, itemsOn } from './checklist-helpers';
import { loggedInAgent, resetDb, TEST_TODAY, testDeps, testModules } from './helpers';

type Agent = Awaited<ReturnType<typeof loggedInAgent>>;

const TOMORROW = '2026-12-09';
const UP_TO_DATE: TemplateCreate = {
  name: 'Morning',
  schedule: { kind: 'daily' },
  items: [{ text: 'Stay up to date', subItems: [{ text: 'Emails' }, { text: 'Slack' }] }, 'Stretch'],
};

let agent: Agent;

beforeEach(async () => {
  const deps = await testDeps({ clock: fixedClock(TEST_TODAY) });
  await resetDb(deps.db);
  agent = await loggedInAgent(createApp(deps, testModules()));
});

const tick = (id: string, body: object) => agent.patch(`/api/checklist/day-items/${id}`).send(body);
const parentOn = async (date: string) => (await itemsOn(agent, date))[0]!;
const ticks = (item: DayItemView) => [item.done, ...(item.subItems ?? []).map((sub) => sub.done)];

describe('a template item with sub-items', () => {
  it('is stored with them, and copies them unticked onto the day', async () => {
    const template = await addTemplate(agent, UP_TO_DATE);
    expect(template.items.map(({ text, subItems }) => ({ text, subItems }))).toEqual([
      { text: 'Stay up to date', subItems: [{ text: 'Emails' }, { text: 'Slack' }] },
      { text: 'Stretch', subItems: undefined },
    ]);
    const [parent, plain] = await itemsOn(agent, TEST_TODAY);
    expect(parent).toMatchObject({
      text: 'Stay up to date',
      done: false,
      subItems: [
        { text: 'Emails', done: false },
        { text: 'Slack', done: false },
      ],
    });
    expect(plain).not.toHaveProperty('subItems');
  });

  it('answers the same template again for a repeated create, and 409 when the sub-items differ', async () => {
    const id = '0d6f1c2e-5b7a-4c1d-9e3f-2a4b6c8d0e1f';
    await addTemplate(agent, { ...UP_TO_DATE, id });
    expect((await agent.post('/api/checklist/templates').send({ ...UP_TO_DATE, id })).status).toBe(200);
    const changed = { ...UP_TO_DATE, id, items: [{ text: 'Stay up to date', subItems: ['Emails'] }, 'Stretch'] };
    expect((await agent.post('/api/checklist/templates').send(changed)).status).toBe(409);
  });

  it('takes sub-items on a new item and on an edit, reaching only days not stored yet', async () => {
    const { id } = await addTemplate(agent, { name: 'Evening', schedule: { kind: 'daily' }, items: ['Read'] });
    await itemsOn(agent, TEST_TODAY);
    const added = await agent
      .post(`/api/checklist/templates/${id}/items`)
      .send({ text: 'Tidy up', subItems: ['Desk', 'Kitchen'] });
    expect(added.status).toBe(201);
    expect(added.body.subItems).toEqual([{ text: 'Desk' }, { text: 'Kitchen' }]);

    const edited = await agent.patch(`/api/checklist/template-items/${added.body.id}`).send({ subItems: ['Desk'] });
    expect(edited.body.subItems).toEqual([{ text: 'Desk' }]);
    expect((await itemsOn(agent, TEST_TODAY)).map((item) => item.text)).toEqual(['Read']);
    expect((await itemsOn(agent, TOMORROW))[1]).toMatchObject({
      text: 'Tidy up',
      preview: true,
      subItems: [{ text: 'Desk', done: false }],
    });
  });
});

describe('ticking a to-do with sub-items', () => {
  beforeEach(async () => {
    await addTemplate(agent, UP_TO_DATE);
  });

  it('ticks the to-do once every sub-item is ticked, and unticks it when one is unticked', async () => {
    const { id } = await parentOn(TEST_TODAY);
    expect((await tick(id, { sub: 0, done: true })).body).toMatchObject({ done: false });
    expect(ticks(await parentOn(TEST_TODAY))).toEqual([false, true, false]);

    await tick(id, { sub: 1, done: true });
    expect(ticks(await parentOn(TEST_TODAY))).toEqual([true, true, true]);

    await tick(id, { sub: 0, done: false });
    expect(ticks(await parentOn(TEST_TODAY))).toEqual([false, false, true]);
  });

  it('ticks and unticks every sub-item with the to-do', async () => {
    const { id } = await parentOn(TEST_TODAY);
    await tick(id, { sub: 0, done: true });
    await tick(id, { done: true });
    expect(ticks(await parentOn(TEST_TODAY))).toEqual([true, true, true]);
    await tick(id, { done: false });
    expect(ticks(await parentOn(TEST_TODAY))).toEqual([false, false, false]);
  });

  it('stores a future day when one of its preview sub-items is ticked', async () => {
    const preview = await parentOn(TOMORROW);
    expect(preview.preview).toBe(true);
    const res = await agent
      .patch(`/api/checklist/days/${TOMORROW}/template-items/${preview.templateItemId}`)
      .send({ sub: 1, done: true });
    expect(res.status).toBe(200);
    const stored = await parentOn(TOMORROW);
    expect(stored.preview).toBe(false);
    expect(ticks(stored)).toEqual([false, false, true]);
  });

  it('edits the day’s to-do on its own: its text and sub-items, keeping the ticks of the kept ones', async () => {
    const { id } = await parentOn(TEST_TODAY);
    await tick(id, { sub: 1, done: true });
    const res = await tick(id, { text: 'News', subItems: ['Slack', 'Email', 'X'] });
    expect(res.status).toBe(200);
    const edited = await parentOn(TEST_TODAY);
    expect(edited.text).toBe('News');
    expect(edited.subItems).toEqual([
      { text: 'Slack', done: true },
      { text: 'Email', done: false },
      { text: 'X', done: false },
    ]);
    // The template is a blueprint: it keeps its own text and sub-items.
    const [template] = (await agent.get('/api/checklist/templates')).body;
    const detail = (await agent.get(`/api/checklist/templates/${template.id}`)).body;
    expect(detail.items[0]).toMatchObject({
      text: 'Stay up to date',
      subItems: [{ text: 'Emails' }, { text: 'Slack' }],
    });
  });

  it('ticks the to-do when the only open sub-items are edited away, and gives a one-off to-do sub-items', async () => {
    const { id } = await parentOn(TEST_TODAY);
    await tick(id, { sub: 1, done: true });
    await tick(id, { subItems: ['Slack'] });
    expect(ticks(await parentOn(TEST_TODAY))).toEqual([true, true]);

    const added = await agent.post(`/api/checklist/days/${TEST_TODAY}/items`).send({ text: 'Trip' });
    await tick(added.body.id, { subItems: ['Passport', 'Charger'] });
    const trip = (await itemsOn(agent, TEST_TODAY)).find((item) => item.text === 'Trip')!;
    expect(ticks(trip)).toEqual([false, false, false]);
  });

  it('refuses a sub-item that does not exist, and a sub-item without done', async () => {
    const { id } = await parentOn(TEST_TODAY);
    expect((await tick(id, { sub: 2, done: true })).status).toBe(404);
    expect((await tick(id, { sub: 0 })).status).toBe(400);
  });

  it('brings a dropped to-do back by Fill from template with nothing ticked', async () => {
    const parent = await parentOn(TEST_TODAY);
    await tick(parent.id, { done: true });
    expect((await agent.delete(`/api/checklist/day-items/${parent.id}`)).status).toBe(204);
    const [{ id: templateId }] = (await agent.get('/api/checklist/templates')).body;
    await agent.post(`/api/checklist/days/${TEST_TODAY}/fill`).send({ templateId });
    expect(ticks(await parentOn(TEST_TODAY))).toEqual([false, false, false]);
  });
});

describe('nested sub-items', () => {
  const WORK: TemplateCreate = {
    name: 'Work',
    schedule: { kind: 'daily' },
    items: [
      {
        text: 'Work',
        subItems: [{ text: 'Cihazone', subItems: [{ text: 'Orders' }, { text: 'Stock' }] }, { text: 'Magnetary' }],
      },
    ],
  };

  it('copies a nested template item onto the day, nothing ticked', async () => {
    await addTemplate(agent, WORK);
    expect((await parentOn(TEST_TODAY)).subItems).toEqual([
      {
        text: 'Cihazone',
        done: false,
        subItems: [
          { text: 'Orders', done: false },
          { text: 'Stock', done: false },
        ],
      },
      { text: 'Magnetary', done: false },
    ]);
  });

  it('ticks a sub-item with everything under it, and its parent once all its children are ticked', async () => {
    await addTemplate(agent, WORK);
    const { id } = await parentOn(TEST_TODAY);

    await tick(id, { sub: [0, 0], done: true });
    let item = await parentOn(TEST_TODAY);
    expect(item.subItems![0]!.done).toBe(false);
    await tick(id, { sub: [0, 1], done: true });
    item = await parentOn(TEST_TODAY);
    expect(item.subItems![0]!.done).toBe(true);
    expect(item.done).toBe(false);

    await tick(id, { sub: [1], done: true });
    expect((await parentOn(TEST_TODAY)).done).toBe(true);

    await tick(id, { sub: 0, done: false });
    item = await parentOn(TEST_TODAY);
    expect(item.done).toBe(false);
    expect(item.subItems![0]!.subItems!.map((sub) => sub.done)).toEqual([false, false]);
  });

  it('keeps nested ticks across an edit, matching texts among siblings', async () => {
    await addTemplate(agent, WORK);
    const { id } = await parentOn(TEST_TODAY);
    await tick(id, { sub: [0, 1], done: true });
    await tick(id, {
      subItems: [{ text: 'Cihazone', subItems: [{ text: 'Stock' }, { text: 'Ads' }] }, { text: 'Magnetary' }],
    });
    expect((await parentOn(TEST_TODAY)).subItems![0]!.subItems).toEqual([
      { text: 'Stock', done: true },
      { text: 'Ads', done: false },
    ]);
  });

  it('refuses a fourth level and a path to nothing', async () => {
    await addTemplate(agent, WORK);
    const { id } = await parentOn(TEST_TODAY);
    const deep = await tick(id, {
      subItems: [{ text: 'A', subItems: [{ text: 'B', subItems: [{ text: 'C' }] }] }],
    });
    expect(deep.status).toBe(400);
    expect((await tick(id, { sub: [1, 0], done: true })).status).toBe(404);
  });
});
