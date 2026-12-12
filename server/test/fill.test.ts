import type { DayItemView, DayView, TemplateDetailView } from '@magnetary/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type AppDeps } from '../src/app';
import { fixedClock, type FixedClock } from '../src/clock';
import { addTemplate, itemsOn, MORNING, storedRows, WEEKEND } from './checklist-helpers';
import { loggedInAgent, resetDb, TEST_TODAY, testDeps, testModules } from './helpers';

type Agent = Awaited<ReturnType<typeof loggedInAgent>>;

const DAY = 24 * 60 * 60 * 1000;
const WEDNESDAY = '2026-12-09';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

let clock: FixedClock;
let deps: AppDeps;
let agent: Agent;

beforeEach(async () => {
  clock = fixedClock(TEST_TODAY);
  deps = await testDeps({ clock });
  await resetDb(deps.db);
  agent = await loggedInAgent(createApp(deps, testModules()));
});

const texts = (items: DayItemView[]) => items.map((item) => item.text);
const fill = (date: string, templateId: string) => agent.post(`/api/checklist/days/${date}/fill`).send({ templateId });
const switchOff = (template: TemplateDetailView) =>
  agent.patch(`/api/checklist/templates/${template.id}`).send({ on: false });

describe('POST /api/checklist/days/:date/fill', () => {
  it('adds every item of a template to today, even when it is off and its schedule doesn’t match', async () => {
    await addTemplate(agent, MORNING);
    const weekend = await addTemplate(agent, WEEKEND);
    await switchOff(weekend);

    const res = await fill(TEST_TODAY, weekend.id);
    expect(res.status).toBe(200);
    expect(res.body.added).toBe(1);
    const day = res.body.day as DayView;
    expect(day.date).toBe(TEST_TODAY);
    expect(texts(day.items)).toEqual(['Stretch', 'Water the plants', 'Laundry']);
    expect(day.items.at(-1)).toEqual({
      id: expect.any(String),
      text: 'Laundry',
      done: false,
      carriedFrom: null,
      templateItemId: weekend.items[0]!.id,
      preview: false,
    });
    expect(await itemsOn(agent, TEST_TODAY)).toEqual(day.items);
  });

  it('skips items already on the day and brings back dropped ones in their place', async () => {
    const morning = await addTemplate(agent, MORNING);
    const [stretch, water] = await itemsOn(agent, TEST_TODAY);
    expect((await agent.delete(`/api/checklist/day-items/${stretch!.id}`)).status).toBe(204);
    expect(await itemsOn(agent, TEST_TODAY)).toHaveLength(1);

    const res = await fill(TEST_TODAY, morning.id);
    expect(res.status).toBe(200);
    expect(res.body.added).toBe(1);
    expect((res.body.day as DayView).items.map((item) => [item.id, item.text])).toEqual([
      [stretch!.id, 'Stretch'],
      [water!.id, 'Water the plants'],
    ]);
    const rows = await storedRows(deps.db, TEST_TODAY);
    expect(rows.map((row) => [row.text, row.droppedAt])).toEqual([
      ['Stretch', null],
      ['Water the plants', null],
    ]);
  });

  it('brings a dropped to-do back unticked', async () => {
    const morning = await addTemplate(agent, MORNING);
    const [stretch] = await itemsOn(agent, TEST_TODAY);
    expect((await agent.patch(`/api/checklist/day-items/${stretch!.id}`).send({ done: true })).status).toBe(200);
    expect((await agent.delete(`/api/checklist/day-items/${stretch!.id}`)).status).toBe(204);
    const dropped = (await storedRows(deps.db, TEST_TODAY)).find((row) => row.id === stretch!.id);
    expect([dropped!.droppedAt === null, dropped!.completedOn]).toEqual([false, TEST_TODAY]);

    const res = await fill(TEST_TODAY, morning.id);
    expect(res.body.added).toBe(1);
    expect((res.body.day as DayView).items.map((item) => [item.text, item.done])).toEqual([
      ['Stretch', false],
      ['Water the plants', false],
    ]);
    const back = (await storedRows(deps.db, TEST_TODAY)).find((row) => row.id === stretch!.id);
    expect([back!.droppedAt, back!.completedOn]).toEqual([null, null]);
  });

  it('counts a dropped to-do once when two fills run together', async () => {
    const morning = await addTemplate(agent, MORNING);
    const [stretch] = await itemsOn(agent, TEST_TODAY);
    for (let round = 0; round < 5; round++) {
      expect((await agent.delete(`/api/checklist/day-items/${stretch!.id}`)).status).toBe(204);
      const answers = await Promise.all([fill(TEST_TODAY, morning.id), fill(TEST_TODAY, morning.id)]);
      expect(answers.map((res) => res.status)).toEqual([200, 200]);
      expect(answers.reduce((sum, res) => sum + (res.body.added as number), 0)).toBe(1);
      expect(texts(await itemsOn(agent, TEST_TODAY))).toEqual(['Stretch', 'Water the plants']);
    }
  });

  it('adds nothing when filled again', async () => {
    const weekend = await addTemplate(agent, WEEKEND);
    expect((await fill(TEST_TODAY, weekend.id)).body.added).toBe(1);
    const again = await fill(TEST_TODAY, weekend.id);
    expect(again.body.added).toBe(0);
    expect(texts((again.body.day as DayView).items)).toEqual(['Laundry']);
    expect(await storedRows(deps.db, TEST_TODAY)).toHaveLength(1);
  });

  it('adds an item that starts tomorrow', async () => {
    const morning = await addTemplate(agent, MORNING);
    await agent.post(`/api/checklist/templates/${morning.id}/items`).send({ text: 'Read' });
    const res = await fill(TEST_TODAY, morning.id);
    expect(res.body.added).toBe(1);
    expect(texts((res.body.day as DayView).items)).toEqual(['Stretch', 'Water the plants', 'Read']);
  });

  it('leaves out archived items', async () => {
    const extras = await addTemplate(agent, { name: 'Extras', schedule: { kind: 'weekends' }, items: ['A', 'B', 'C'] });
    await agent.patch(`/api/checklist/template-items/${extras.items[1]!.id}`).send({ archived: true });
    const res = await fill(TEST_TODAY, extras.id);
    expect(res.body.added).toBe(2);
    expect(texts((res.body.day as DayView).items)).toEqual(['A', 'C']);
  });

  it('stores a future day first, then fills it', async () => {
    await addTemplate(agent, MORNING);
    const weekend = await addTemplate(agent, WEEKEND);
    const res = await fill(WEDNESDAY, weekend.id);
    expect(res.status).toBe(200);
    expect(res.body.added).toBe(1);
    const items = (res.body.day as DayView).items;
    expect(texts(items)).toEqual(['Stretch', 'Water the plants', 'Laundry']);
    expect(items.map((item) => item.preview)).toEqual([false, false, false]);
    expect(await storedRows(deps.db, WEDNESDAY)).toHaveLength(3);
  });

  it('stores each item once when two fills run together', async () => {
    const extras = await addTemplate(agent, { name: 'Extras', schedule: { kind: 'weekends' }, items: ['A', 'B', 'C'] });
    // Weekdays, so the day's own schedule has nothing to store before the fills.
    for (const date of ['2026-12-10', '2026-12-11', '2026-12-14']) {
      const answers = await Promise.all([fill(date, extras.id), fill(date, extras.id)]);
      expect(answers.map((res) => res.status)).toEqual([200, 200]);
      expect(answers.reduce((sum, res) => sum + (res.body.added as number), 0)).toBe(3);
      const rows = await storedRows(deps.db, date);
      expect(rows.map((row) => row.text)).toEqual(['A', 'B', 'C']);
    }
  });

  it('refuses a past day, an archived template and an unknown one', async () => {
    const morning = await addTemplate(agent, MORNING);
    const weekend = await addTemplate(agent, WEEKEND);
    await agent.patch(`/api/checklist/templates/${weekend.id}`).send({ archived: true });

    clock.advance(DAY);
    const past = await fill(TEST_TODAY, morning.id);
    expect([past.status, past.body]).toEqual([400, { error: 'day_in_past' }]);
    expect(await storedRows(deps.db, TEST_TODAY)).toHaveLength(2);

    const archived = await fill(WEDNESDAY, weekend.id);
    expect([archived.status, archived.body]).toEqual([409, { error: 'template_archived' }]);
    const unknown = await fill(WEDNESDAY, MISSING_ID);
    expect([unknown.status, unknown.body]).toEqual([404, { error: 'not_found' }]);
    expect(await storedRows(deps.db, WEDNESDAY)).toHaveLength(0);
  });

  it('rejects a malformed body or date', async () => {
    const { id } = await addTemplate(agent, WEEKEND);
    const url = `/api/checklist/days/${TEST_TODAY}/fill`;
    for (const body of [{}, { templateId: 'nope' }, { templateId: id, extra: 1 }, { templateId: 1 }]) {
      const res = await agent.post(url).send(body);
      expect([JSON.stringify(body), res.status, res.body.error]).toEqual([JSON.stringify(body), 400, 'validation']);
    }
    const badDate = await agent.post('/api/checklist/days/tomorrow/fill').send({ templateId: id });
    expect([badDate.status, badDate.body.error]).toEqual([400, 'validation']);
    expect(await storedRows(deps.db, TEST_TODAY)).toHaveLength(0);
  });
});
