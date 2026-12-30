import type { DayItemView, TemplateDetailView } from '@magnetary/shared';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type AppDeps, runJob } from './support/app';
import { fixedClock, type FixedClock } from './support/clock';
import { dayItems } from './support/schema';
import { addTemplate, forgetStoredDays, itemsOn, MORNING, storedRows, WEEKEND } from './checklist-helpers';
import { loggedInAgent, resetDb, TEST_TODAY, testDeps } from './helpers';

type Agent = Awaited<ReturnType<typeof loggedInAgent>>;

const DAY = 24 * 60 * 60 * 1000;
const WEDNESDAY = '2026-12-09';
const SATURDAY = '2026-12-12';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

let clock: FixedClock;
let deps: AppDeps;
let agent: Agent;

beforeEach(async () => {
  clock = fixedClock(TEST_TODAY);
  deps = await testDeps({ clock });
  await resetDb(deps.db);
  agent = await loggedInAgent(createApp(deps));
});

const texts = (items: DayItemView[]) => items.map((item) => item.text);
const textsOn = async (date: string) => texts(await itemsOn(agent, date));
const itemOf = (template: TemplateDetailView, text: string) => template.items.find((item) => item.text === text)!;
const templateItemUrl = (date: string, templateItemId: string) =>
  `/api/checklist/days/${date}/template-items/${templateItemId}`;
const runChecklistJob = () => runJob(deps, 'checklist', 'ensure today');

async function addOneOff(date: string, text: string): Promise<DayItemView> {
  const res = await agent.post(`/api/checklist/days/${date}/items`).send({ text });
  expect(res.status).toBe(201);
  return res.body as DayItemView;
}

describe('a day’s list from the templates', () => {
  it('fills today from every switched-on template whose schedule matches, once', async () => {
    const morning = await addTemplate(agent, MORNING);
    await addTemplate(agent, WEEKEND);
    // Nobody has read today yet.
    await forgetStoredDays(deps.db);

    const first = await itemsOn(agent, TEST_TODAY);
    expect(first).toEqual([
      {
        id: expect.any(String),
        text: 'Stretch',
        done: false,
        carriedFrom: null,
        templateItemId: itemOf(morning, 'Stretch').id,
        preview: false,
      },
      {
        id: expect.any(String),
        text: 'Water the plants',
        done: false,
        carriedFrom: null,
        templateItemId: itemOf(morning, 'Water the plants').id,
        preview: false,
      },
    ]);
    expect(await itemsOn(agent, TEST_TODAY)).toEqual(first);
    expect(await storedRows(deps.db, TEST_TODAY)).toHaveLength(2);
  });

  it('joins today’s list when a template is created, if its schedule matches today', async () => {
    await addTemplate(agent, MORNING);
    await addTemplate(agent, WEEKEND);
    expect((await storedRows(deps.db, TEST_TODAY)).map((row) => row.text)).toEqual(['Stretch', 'Water the plants']);
  });

  it('previews a future day without storing it', async () => {
    const morning = await addTemplate(agent, MORNING);
    const weekend = await addTemplate(agent, WEEKEND);
    const items = await itemsOn(agent, SATURDAY);
    expect(items).toEqual([
      {
        id: `preview:${itemOf(morning, 'Stretch').id}`,
        text: 'Stretch',
        done: false,
        carriedFrom: null,
        templateItemId: itemOf(morning, 'Stretch').id,
        preview: true,
      },
      {
        id: `preview:${itemOf(morning, 'Water the plants').id}`,
        text: 'Water the plants',
        done: false,
        carriedFrom: null,
        templateItemId: itemOf(morning, 'Water the plants').id,
        preview: true,
      },
      {
        id: `preview:${itemOf(weekend, 'Laundry').id}`,
        text: 'Laundry',
        done: false,
        carriedFrom: null,
        templateItemId: itemOf(weekend, 'Laundry').id,
        preview: true,
      },
    ]);
    expect(await storedRows(deps.db, SATURDAY)).toHaveLength(0);
  });

  it('stores a future day when a to-do is added to it, template items first', async () => {
    await addTemplate(agent, MORNING);
    await addTemplate(agent, WEEKEND);
    const added = await addOneOff(SATURDAY, 'Call Elvin');
    expect(added).toEqual({
      id: expect.any(String),
      text: 'Call Elvin',
      done: false,
      carriedFrom: null,
      templateItemId: null,
      preview: false,
    });
    const items = await itemsOn(agent, SATURDAY);
    expect(texts(items)).toEqual(['Stretch', 'Water the plants', 'Laundry', 'Call Elvin']);
    expect(items.map((item) => item.preview)).toEqual([false, false, false, false]);
    expect(await storedRows(deps.db, SATURDAY)).toHaveLength(4);
  });

  /** A phone that was offline sends its ticks days later, and the laptop slept through the day they belong to. */
  it('stores a day the server slept through when one of its to-dos is ticked late, after a late one-off too', async () => {
    const morning = await addTemplate(agent, MORNING);
    clock.advance(3 * DAY);
    expect(await textsOn(WEDNESDAY)).toEqual([]);

    await addOneOff(WEDNESDAY, 'Call Elvin');
    const url = templateItemUrl(WEDNESDAY, itemOf(morning, 'Stretch').id);
    expect((await agent.patch(url).send({ done: true })).status).toBe(200);
    const rows = await storedRows(deps.db, WEDNESDAY);
    expect(rows.map((row) => [row.text, row.completedOn]).sort()).toEqual([
      ['Call Elvin', null],
      ['Stretch', WEDNESDAY],
      ['Water the plants', null],
    ]);
  });

  it('never fills a day more than 30 days back, however late the tick', async () => {
    const morning = await addTemplate(agent, MORNING);
    clock.advance(32 * DAY);
    const url = templateItemUrl(WEDNESDAY, itemOf(morning, 'Stretch').id);
    expect((await agent.patch(url).send({ done: true })).status).toBe(404);
    expect((await agent.delete(url)).status).toBe(404);
    expect(await storedRows(deps.db, WEDNESDAY)).toHaveLength(0);
  });

  it('ticks and removes preview items through their template item, storing the day', async () => {
    const morning = await addTemplate(agent, MORNING);
    const weekend = await addTemplate(agent, WEEKEND);

    const ticked = await agent.patch(templateItemUrl(SATURDAY, itemOf(weekend, 'Laundry').id)).send({ done: true });
    expect(ticked.status).toBe(200);
    expect(ticked.body).toMatchObject({ text: 'Laundry', done: true, preview: false });
    const removed = await agent.delete(templateItemUrl(SATURDAY, itemOf(morning, 'Stretch').id));
    expect(removed.status).toBe(204);

    const items = await itemsOn(agent, SATURDAY);
    expect(texts(items)).toEqual(['Water the plants', 'Laundry']);
    expect(items.map((item) => [item.done, item.preview])).toEqual([
      [false, false],
      [true, false],
    ]);
  });

  it('answers 404 for a template item not planned on that day', async () => {
    const morning = await addTemplate(agent, MORNING);
    const weekend = await addTemplate(agent, WEEKEND);
    const stretch = itemOf(morning, 'Stretch').id;
    const laundry = itemOf(weekend, 'Laundry').id;
    const notFound = { error: 'not_found' };

    expect((await agent.patch(templateItemUrl(WEDNESDAY, laundry)).send({ done: true })).body).toEqual(notFound);
    expect((await agent.delete(templateItemUrl(WEDNESDAY, laundry))).status).toBe(404);

    await agent.patch(`/api/checklist/templates/${morning.id}`).send({ on: false });
    const off = await agent.patch(templateItemUrl(SATURDAY, stretch)).send({ done: true });
    expect([off.status, off.body]).toEqual([404, notFound]);
    expect((await agent.delete(templateItemUrl(SATURDAY, stretch))).status).toBe(404);

    expect((await agent.patch(templateItemUrl(SATURDAY, MISSING_ID)).send({ done: true })).status).toBe(404);
    expect((await agent.delete(templateItemUrl(SATURDAY, MISSING_ID))).status).toBe(404);
    expect((await agent.patch(templateItemUrl(SATURDAY, 'nope')).send({ done: true })).status).toBe(400);
    expect((await agent.delete(templateItemUrl(SATURDAY, 'nope'))).status).toBe(400);
  });

  it('drops a template to-do instead of deleting it, so it never comes back', async () => {
    await addTemplate(agent, MORNING);
    const [stretch] = await itemsOn(agent, TEST_TODAY);

    expect((await agent.delete(`/api/checklist/day-items/${stretch!.id}`)).status).toBe(204);
    expect(await textsOn(TEST_TODAY)).toEqual(['Water the plants']);
    expect(await textsOn(TEST_TODAY)).toEqual(['Water the plants']);
    await runChecklistJob();
    expect(await textsOn(TEST_TODAY)).toEqual(['Water the plants']);

    const rows = await storedRows(deps.db, TEST_TODAY);
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.id === stretch!.id)!.droppedAt).toBeInstanceOf(Date);
    const patched = await agent.patch(`/api/checklist/day-items/${stretch!.id}`).send({ done: true });
    expect([patched.status, patched.body]).toEqual([404, { error: 'not_found' }]);
    expect((await agent.delete(`/api/checklist/day-items/${stretch!.id}`)).status).toBe(404);
  });

  it('keeps a dropped to-do dropped on a previewed day too', async () => {
    const morning = await addTemplate(agent, MORNING);
    await agent.delete(templateItemUrl(SATURDAY, itemOf(morning, 'Stretch').id));
    expect(await textsOn(SATURDAY)).toEqual(['Water the plants']);
  });

  it('deletes a one-off to-do outright, as before', async () => {
    const { id } = await addOneOff(TEST_TODAY, 'Renew domain');
    expect((await agent.delete(`/api/checklist/day-items/${id}`)).status).toBe(204);
    expect(await storedRows(deps.db, TEST_TODAY)).toHaveLength(0);
    expect((await agent.delete(`/api/checklist/day-items/${id}`)).status).toBe(404);
  });

  it('carries an unfinished one-off to the next day but leaves template to-dos on their day', async () => {
    await addTemplate(agent, MORNING);
    await addOneOff(TEST_TODAY, 'Renew domain');
    const day8 = await itemsOn(agent, TEST_TODAY);
    expect(texts(day8)).toEqual(['Stretch', 'Water the plants', 'Renew domain']);

    clock.advance(DAY);
    const day9 = await itemsOn(agent, WEDNESDAY);
    expect(day9.map((item) => [item.text, item.carriedFrom])).toEqual([
      ['Renew domain', TEST_TODAY],
      ['Stretch', null],
      ['Water the plants', null],
    ]);
    const day8Ids = new Set(day8.map((item) => item.id));
    expect(day9.filter((item) => item.templateItemId !== null).some((item) => day8Ids.has(item.id))).toBe(false);
  });

  it('never fills a past day, even one that was never read', async () => {
    await addTemplate(agent, MORNING);
    clock.advance(2 * DAY);
    expect(await itemsOn(agent, WEDNESDAY)).toEqual([]);
    expect(await storedRows(deps.db, WEDNESDAY)).toHaveLength(0);
  });

  it('starts a template switched on today from tomorrow', async () => {
    const weekend = await addTemplate(agent, WEEKEND);
    await agent.patch(`/api/checklist/templates/${weekend.id}`).send({ schedule: { kind: 'daily' } });
    await agent.patch(`/api/checklist/templates/${weekend.id}`).send({ on: false });
    const on = await agent.patch(`/api/checklist/templates/${weekend.id}`).send({ on: true });
    expect(on.body.activeFrom).toBe(WEDNESDAY);
    expect(await textsOn(TEST_TODAY)).toEqual([]);
    expect(await textsOn(WEDNESDAY)).toEqual(['Laundry']);
  });

  it('leaves out deleted items and archived templates', async () => {
    const morning = await addTemplate(agent, MORNING);
    const weekend = await addTemplate(agent, WEEKEND);
    await agent.delete(`/api/checklist/template-items/${itemOf(morning, 'Water the plants').id}`);
    await agent.patch(`/api/checklist/templates/${weekend.id}`).send({ archived: true });

    expect(await textsOn(SATURDAY)).toEqual(['Stretch']);
    clock.advance(4 * DAY);
    expect(await textsOn(SATURDAY)).toEqual(['Stretch']);
    expect(await storedRows(deps.db, SATURDAY)).toHaveLength(1);
  });

  it('stores each template item once when ensures run together', async () => {
    await addTemplate(agent, MORNING);
    for (let round = 0; round < 5; round++) {
      await forgetStoredDays(deps.db);
      const answers = await Promise.all([
        agent.get(`/api/checklist/days/${TEST_TODAY}`),
        agent.get(`/api/checklist/days/${TEST_TODAY}`),
        agent.get(`/api/checklist/days/${TEST_TODAY}`),
        agent.get('/api/home?currency=USD'),
        runChecklistJob(),
      ]);
      expect(answers.slice(0, 4).map((res) => (res as { status: number }).status)).toEqual([200, 200, 200, 200]);
      const rows = await storedRows(deps.db, TEST_TODAY);
      expect(rows.map((row) => [row.text, row.position])).toEqual([
        ['Stretch', 0],
        ['Water the plants', 1],
      ]);
    }
  });
});

describe('a template changing on the day it is read', () => {
  const ORIGINAL = ['Stretch', 'Water the plants'];

  /** A template whose list nobody has read yet today, then one change to it. */
  async function changeUnread(change: (morning: TemplateDetailView) => Promise<unknown>) {
    const morning = await addTemplate(agent, MORNING);
    await forgetStoredDays(deps.db);
    await change(morning);
  }

  it('keeps today’s list when an item is renamed or added', async () => {
    await changeUnread(async (morning) => {
      await agent
        .patch(`/api/checklist/template-items/${itemOf(morning, 'Stretch').id}`)
        .send({ text: 'Stretch 10 min' });
      await agent.post(`/api/checklist/templates/${morning.id}/items`).send({ text: 'Read' });
    });
    const items = await itemsOn(agent, TEST_TODAY);
    expect(texts(items)).toEqual(ORIGINAL);
    expect(await itemsOn(agent, TEST_TODAY)).toEqual(items);
    expect(await textsOn(WEDNESDAY)).toEqual(['Stretch 10 min', 'Water the plants', 'Read']);
  });

  it('keeps today’s list when an item is deleted', async () => {
    await changeUnread((morning) => agent.delete(`/api/checklist/template-items/${itemOf(morning, 'Stretch').id}`));
    expect(await textsOn(TEST_TODAY)).toEqual(ORIGINAL);
    expect(await textsOn(WEDNESDAY)).toEqual(['Water the plants']);
  });

  it('keeps today’s list when the template’s items are reordered', async () => {
    await changeUnread((morning) =>
      agent
        .post(`/api/checklist/templates/${morning.id}/reorder`)
        .send({ ids: morning.items.map((i) => i.id).reverse() }),
    );
    expect(await textsOn(TEST_TODAY)).toEqual(ORIGINAL);
    expect(await textsOn(WEDNESDAY)).toEqual(['Water the plants', 'Stretch']);
  });

  it.each([
    ['its schedule changes', { schedule: { kind: 'weekdays' } }, ORIGINAL],
    ['it is switched off', { on: false }, []],
    ['it is archived', { archived: true }, []],
  ])('keeps today’s list when %s, and previews tomorrow from the change', async (_name, patch, tomorrow) => {
    await changeUnread((morning) => agent.patch(`/api/checklist/templates/${morning.id}`).send(patch));
    expect(await textsOn(TEST_TODAY)).toEqual(ORIGINAL);
    expect(await textsOn(WEDNESDAY)).toEqual(tomorrow);
  });

  it('keeps today’s list when it is switched off and on again, and starts it tomorrow', async () => {
    await changeUnread(async (morning) => {
      await agent.patch(`/api/checklist/templates/${morning.id}`).send({ on: false });
      await agent.patch(`/api/checklist/templates/${morning.id}`).send({ on: true });
    });
    expect(await textsOn(TEST_TODAY)).toEqual(ORIGINAL);
    expect(await textsOn(WEDNESDAY)).toEqual(ORIGINAL);
  });
});

describe('days that are already past', () => {
  it('stays unfilled when a one-off to-do is added to it', async () => {
    await addTemplate(agent, MORNING);
    await forgetStoredDays(deps.db);
    clock.advance(DAY);
    await addOneOff(TEST_TODAY, 'Late note');
    expect((await storedRows(deps.db, TEST_TODAY)).map((row) => row.text)).toEqual(['Late note']);
    expect(await textsOn(TEST_TODAY)).toEqual(['Late note']);
  });
});

describe('reading today again after the templates change', () => {
  it('keeps the same rows when a template is renamed or switched off after today was read', async () => {
    const morning = await addTemplate(agent, MORNING);
    const first = await itemsOn(agent, TEST_TODAY);

    await agent.patch(`/api/checklist/templates/${morning.id}`).send({ name: 'Mornings' });
    expect(await itemsOn(agent, TEST_TODAY)).toEqual(first);
    await agent.patch(`/api/checklist/templates/${morning.id}`).send({ on: false });
    expect(await itemsOn(agent, TEST_TODAY)).toEqual(first);
    expect((await storedRows(deps.db, TEST_TODAY)).map((row) => row.id)).toEqual(first.map((item) => item.id));
  });
});

describe('reordering a day', () => {
  it('reorders the day’s own to-dos, template ones included, and refuses a dropped one', async () => {
    await addTemplate(agent, MORNING);
    const call = await addOneOff(TEST_TODAY, 'Call Elvin');
    const [stretch, water] = await itemsOn(agent, TEST_TODAY);
    const reorder = (ids: string[]) => agent.post(`/api/checklist/days/${TEST_TODAY}/reorder`).send({ ids });

    expect((await reorder([call.id, water!.id, stretch!.id])).status).toBe(204);
    expect(await textsOn(TEST_TODAY)).toEqual(['Call Elvin', 'Water the plants', 'Stretch']);
    expect((await reorder([call.id, water!.id])).body).toEqual({ error: 'invalid_reorder' });

    await agent.delete(`/api/checklist/day-items/${stretch!.id}`);
    const withDropped = await reorder([call.id, water!.id, stretch!.id]);
    expect([withDropped.status, withDropped.body]).toEqual([400, { error: 'invalid_reorder' }]);
    expect((await reorder([water!.id, call.id])).status).toBe(204);
    expect(await textsOn(TEST_TODAY)).toEqual(['Water the plants', 'Call Elvin']);
    expect(await deps.db.select().from(dayItems).where(eq(dayItems.id, stretch!.id))).toHaveLength(1);
  });
});
