import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { fixedClock } from '../src/clock';
import { addTemplate, itemsOn } from './checklist-helpers';
import { loggedInAgent, resetDb, TEST_TODAY, testDeps, testModules } from './helpers';

type Agent = Awaited<ReturnType<typeof loggedInAgent>>;
type Item = { id: string; text: string; done: boolean };

let agent: Agent;

beforeEach(async () => {
  const deps = await testDeps({ clock: fixedClock(TEST_TODAY) });
  await resetDb(deps.db);
  agent = await loggedInAgent(createApp(deps, testModules()));
});

const texts = async (date: string) => (await itemsOn(agent, date)).map((item) => item.text);
const archivedOn = async (date: string): Promise<Item[]> =>
  (await agent.get(`/api/checklist/days/${date}`)).body.archived;

describe('archiving a day’s checklist', () => {
  it('moves every to-do into the day’s archive and leaves the next day and the template alone', async () => {
    const template = await addTemplate(agent);
    await agent.post(`/api/checklist/days/${TEST_TODAY}/items`).send({ text: 'Call the bank' });

    const res = await agent.post(`/api/checklist/days/${TEST_TODAY}/archive`);
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
    expect(res.body.archived.map((item: Item) => item.text)).toEqual(['Stretch', 'Water the plants', 'Call the bank']);

    expect(await texts(TEST_TODAY)).toEqual([]);
    expect(await texts('2026-12-09')).toEqual(['Stretch', 'Water the plants']);
    const detail = await agent.get(`/api/checklist/templates/${template.id}`);
    expect(detail.body.items.map((item: { text: string }) => item.text)).toEqual(['Stretch', 'Water the plants']);
  });

  it('restores the archived to-dos with their ticks', async () => {
    await addTemplate(agent);
    const [stretch] = await itemsOn(agent, TEST_TODAY);
    await agent.patch(`/api/checklist/day-items/${stretch!.id}`).send({ done: true });
    await agent.post(`/api/checklist/days/${TEST_TODAY}/archive`);

    const res = await agent.post(`/api/checklist/days/${TEST_TODAY}/restore`);
    expect(res.status).toBe(200);
    expect(res.body.archived).toEqual([]);
    expect(res.body.items.map((item: Item) => [item.text, item.done])).toEqual([
      ['Stretch', true],
      ['Water the plants', false],
    ]);
  });

  it('deletes the archive for good: the template never adds its to-dos back, and Fill from template does', async () => {
    const template = await addTemplate(agent);
    await agent.post(`/api/checklist/days/${TEST_TODAY}/items`).send({ text: 'Call the bank' });
    await agent.post(`/api/checklist/days/${TEST_TODAY}/archive`);

    expect((await agent.delete(`/api/checklist/days/${TEST_TODAY}/archived`)).status).toBe(204);
    expect(await archivedOn(TEST_TODAY)).toEqual([]);
    expect(await texts(TEST_TODAY)).toEqual([]);

    await agent.post(`/api/checklist/days/${TEST_TODAY}/fill`).send({ templateId: template.id });
    expect(await texts(TEST_TODAY)).toEqual(['Stretch', 'Water the plants']);
  });

  it('lets Fill from template bring archived template to-dos back out of the archive', async () => {
    const template = await addTemplate(agent);
    await agent.post('/api/checklist/days/2026-12-10/archive');
    expect(await texts('2026-12-10')).toEqual([]);
    expect(await texts('2026-12-11')).toEqual(['Stretch', 'Water the plants']);

    await agent.post('/api/checklist/days/2026-12-10/fill').send({ templateId: template.id });
    expect(await texts('2026-12-10')).toEqual(['Stretch', 'Water the plants']);
    expect(await archivedOn('2026-12-10')).toEqual([]);
  });

  it('archives a carried to-do under the day it was archived on, so it carries no further', async () => {
    const clockDeps = await testDeps({ clock: fixedClock('2026-12-10') });
    const later = await loggedInAgent(createApp(clockDeps, testModules()));
    await later.post('/api/checklist/days/2026-12-09/items').send({ text: 'Renew the card' });
    expect((await later.get('/api/checklist/days/2026-12-10')).body.items.map((item: Item) => item.text)).toEqual([
      'Renew the card',
    ]);

    await later.post('/api/checklist/days/2026-12-10/archive');
    expect((await later.get('/api/checklist/days/2026-12-10')).body.archived).toMatchObject([
      { text: 'Renew the card', carriedFrom: '2026-12-09' },
    ]);
    expect((await later.get('/api/checklist/days/2026-12-09')).body.items).toEqual([]);
  });

  it('answers an empty day calmly and 400 for a bad date', async () => {
    expect((await agent.post(`/api/checklist/days/${TEST_TODAY}/archive`)).status).toBe(200);
    expect((await agent.post('/api/checklist/days/soon/archive')).status).toBe(400);
    expect((await agent.delete('/api/checklist/days/soon/archived')).status).toBe(400);
  });
});
