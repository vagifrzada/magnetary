import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { fixedClock } from '../src/clock';
import { addTemplate, itemsOn } from './checklist-helpers';
import { loggedInAgent, resetDb, TEST_TODAY, testDeps, testModules } from './helpers';

type Agent = Awaited<ReturnType<typeof loggedInAgent>>;

let agent: Agent;

beforeEach(async () => {
  const deps = await testDeps({ clock: fixedClock(TEST_TODAY) });
  await resetDb(deps.db);
  agent = await loggedInAgent(createApp(deps, testModules()));
});

const texts = async (date: string) => (await itemsOn(agent, date)).map((item) => item.text);

describe('DELETE /api/checklist/days/:date/items', () => {
  it('empties the day, its own to-dos and its template ones, and leaves the next day and the template alone', async () => {
    const template = await addTemplate(agent);
    await agent.post(`/api/checklist/days/${TEST_TODAY}/items`).send({ text: 'Call the bank' });
    expect(await texts(TEST_TODAY)).toEqual(['Stretch', 'Water the plants', 'Call the bank']);

    expect((await agent.delete(`/api/checklist/days/${TEST_TODAY}/items`)).status).toBe(204);

    expect(await texts(TEST_TODAY)).toEqual([]);
    expect(await texts('2026-12-09')).toEqual(['Stretch', 'Water the plants']);
    const detail = await agent.get(`/api/checklist/templates/${template.id}`);
    expect(detail.body.items.map((item: { text: string }) => item.text)).toEqual(['Stretch', 'Water the plants']);
  });

  it('empties a later day that only had previews, and Fill from template brings them back', async () => {
    const template = await addTemplate(agent);
    expect((await agent.delete('/api/checklist/days/2026-12-10/items')).status).toBe(204);
    expect(await texts('2026-12-10')).toEqual([]);
    expect(await texts('2026-12-11')).toEqual(['Stretch', 'Water the plants']);

    await agent.post('/api/checklist/days/2026-12-10/fill').send({ templateId: template.id });
    expect(await texts('2026-12-10')).toEqual(['Stretch', 'Water the plants']);
  });

  it('answers 204 for a day with nothing on it and 400 for a bad date', async () => {
    expect((await agent.delete(`/api/checklist/days/${TEST_TODAY}/items`)).status).toBe(204);
    expect((await agent.delete('/api/checklist/days/soon/items')).status).toBe(400);
  });
});
