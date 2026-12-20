import type { DayItemView } from '@magnetary/shared';
import { eq } from 'drizzle-orm';
import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type AppDeps } from '../src/app';
import { dayNotes } from '../src/db/schema';
import { loggedInAgent, resetDb, testDeps, testModules } from './helpers';

type Agent = Awaited<ReturnType<typeof loggedInAgent>>;
type DayBody = {
  date: string;
  items: DayItemView[];
  note: string;
};

let deps: AppDeps;
let app: Express;
let agent: Agent;

beforeEach(async () => {
  deps = await testDeps();
  await resetDb(deps.db);
  app = createApp(deps, testModules());
  agent = await loggedInAgent(app);
});

async function addItem(date: string, text: string): Promise<string> {
  const res = await agent.post(`/api/checklist/days/${date}/items`).send({ text });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

const view = async (date: string) => (await agent.get(`/api/checklist/days/${date}`)).body as DayBody;
const texts = async (date: string) => (await view(date)).items.map((i) => i.text);

const someId = '0b6f3a7e-2c4d-4e1f-9a8b-1c2d3e4f5a6b';

describe('GET /api/checklist/days/:date', () => {
  it('returns an empty day when nothing exists', async () => {
    const res = await agent.get('/api/checklist/days/2026-12-08');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ date: '2026-12-08', items: [], archived: [], note: '', noteUpdatedAt: null });
  });

  it('rejects an invalid date', async () => {
    expect((await agent.get('/api/checklist/days/2026-13-01')).status).toBe(400);
    expect((await agent.get('/api/checklist/days/tomorrow')).status).toBe(400);
  });
});

describe('POST /api/checklist/days/:date/items', () => {
  it('adds items in order and returns the created item', async () => {
    const res = await agent.post('/api/checklist/days/2026-12-08/items').send({ text: 'Gym' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      text: 'Gym',
      done: false,
      carriedFrom: null,
      templateItemId: null,
      preview: false,
    });
    await addItem('2026-12-08', 'Groceries');
    expect(await texts('2026-12-08')).toEqual(['Gym', 'Groceries']);
  });

  it('puts a new item after the existing ones of that date', async () => {
    await addItem('2026-12-08', 'One');
    await addItem('2026-12-08', 'Two');
    await addItem('2026-12-08', 'Three');
    expect(await texts('2026-12-08')).toEqual(['One', 'Two', 'Three']);
  });

  it('rejects empty text, whitespace text, missing text and text over 200 characters', async () => {
    expect((await agent.post('/api/checklist/days/2026-12-08/items').send({ text: '' })).status).toBe(400);
    expect((await agent.post('/api/checklist/days/2026-12-08/items').send({ text: '   ' })).status).toBe(400);
    expect((await agent.post('/api/checklist/days/2026-12-08/items').send({ text: 'x'.repeat(201) })).status).toBe(400);
    expect((await agent.post('/api/checklist/days/2026-12-08/items').send({})).status).toBe(400);
    expect(await texts('2026-12-08')).toEqual([]);
  });

  it('accepts text of exactly 200 characters', async () => {
    expect((await agent.post('/api/checklist/days/2026-12-08/items').send({ text: 'x'.repeat(200) })).status).toBe(201);
  });

  it('rejects an invalid date', async () => {
    expect((await agent.post('/api/checklist/days/not-a-date/items').send({ text: 'Gym' })).status).toBe(400);
  });

  it('does not show an item created for a future date today', async () => {
    await addItem('2026-12-10', 'Future');
    expect(await texts('2026-12-08')).toEqual([]);
    expect(await texts('2026-12-10')).toEqual(['Future']);
  });
});

describe('POST /api/checklist/days/:date/reorder', () => {
  it('returns the new order after reordering', async () => {
    const first = await addItem('2026-12-08', 'First');
    const second = await addItem('2026-12-08', 'Second');
    const third = await addItem('2026-12-08', 'Third');
    const res = await agent.post('/api/checklist/days/2026-12-08/reorder').send({ ids: [third, first, second] });
    expect(res.status).toBe(204);
    expect(await texts('2026-12-08')).toEqual(['Third', 'First', 'Second']);
  });

  it('rejects ids that miss an item of the date', async () => {
    const first = await addItem('2026-12-08', 'First');
    await addItem('2026-12-08', 'Second');
    const res = await agent.post('/api/checklist/days/2026-12-08/reorder').send({ ids: [first] });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'invalid_reorder' });
  });

  it('rejects an id that belongs to another date', async () => {
    const first = await addItem('2026-12-08', 'First');
    const other = await addItem('2026-12-09', 'Other');
    const res = await agent.post('/api/checklist/days/2026-12-08/reorder').send({ ids: [first, other] });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'invalid_reorder' });
  });

  it('rejects a repeated id and an unknown id, and keeps the order', async () => {
    const first = await addItem('2026-12-08', 'First');
    await addItem('2026-12-08', 'Second');
    const repeated = await agent.post('/api/checklist/days/2026-12-08/reorder').send({ ids: [first, first] });
    expect(repeated.status).toBe(400);
    expect(repeated.body).toEqual({ error: 'invalid_reorder' });
    const unknown = await agent.post('/api/checklist/days/2026-12-08/reorder').send({ ids: [first, someId] });
    expect(unknown.status).toBe(400);
    expect(unknown.body).toEqual({ error: 'invalid_reorder' });
    expect(await texts('2026-12-08')).toEqual(['First', 'Second']);
  });

  it('does not accept carried items in the reorder list', async () => {
    const carried = await addItem('2026-12-05', 'Carried');
    const own = await addItem('2026-12-08', 'Own');
    const res = await agent.post('/api/checklist/days/2026-12-08/reorder').send({ ids: [carried, own] });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'invalid_reorder' });
    expect((await agent.post('/api/checklist/days/2026-12-08/reorder').send({ ids: [own] })).status).toBe(204);
  });

  it('saves reorders of the same day that overlap one after the other, ending in one of their orders', async () => {
    const ids: string[] = [];
    for (const text of ['One', 'Two', 'Three', 'Four', 'Five', 'Six']) ids.push(await addItem('2026-12-08', text));
    const forward = [...ids];
    const backward = [...ids].reverse();
    const orders = Array.from({ length: 10 }, (_, n) => (n % 2 === 0 ? forward : backward));

    const answers = await Promise.all(
      orders.map((order) => agent.post('/api/checklist/days/2026-12-08/reorder').send({ ids: order })),
    );

    expect(answers.map((res) => res.status)).toEqual(orders.map(() => 204));
    const final = (await view('2026-12-08')).items.map((item) => item.id);
    expect([forward, backward]).toContainEqual(final);
  });

  it('accepts an empty list for a date without items', async () => {
    expect((await agent.post('/api/checklist/days/2026-12-08/reorder').send({ ids: [] })).status).toBe(204);
  });

  it('rejects a body that is not a list of uuids and an invalid date', async () => {
    expect((await agent.post('/api/checklist/days/2026-12-08/reorder').send({ ids: ['x'] })).status).toBe(400);
    expect((await agent.post('/api/checklist/days/2026-12-08/reorder').send({})).status).toBe(400);
    expect((await agent.post('/api/checklist/days/nope/reorder').send({ ids: [] })).status).toBe(400);
  });
});

describe('PATCH /api/checklist/day-items/:id', () => {
  it('ticks an item on the given day: done that day, absent the next', async () => {
    const id = await addItem('2026-12-08', 'Gym');
    const res = await agent.patch(`/api/checklist/day-items/${id}`).send({ done: true, on: '2026-12-08' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id, text: 'Gym', done: true, carriedFrom: null, templateItemId: null, preview: false });
    expect((await view('2026-12-08')).items).toEqual([
      { id, text: 'Gym', done: true, carriedFrom: null, templateItemId: null, preview: false },
    ]);
    expect(await texts('2026-12-09')).toEqual([]);
  });

  it('ticks on today when no day is given', async () => {
    const id = await addItem('2026-12-08', 'Gym');
    await agent.patch(`/api/checklist/day-items/${id}`).send({ done: true });
    expect((await view('2026-12-08')).items[0]?.done).toBe(true);
  });

  it('ticks a carried item on the 8th: done and carried on the 8th, open on the 7th, absent on the 9th', async () => {
    const id = await addItem('2026-12-05', 'Renew domain');
    await agent.patch(`/api/checklist/day-items/${id}`).send({ done: true, on: '2026-12-08' });
    expect((await view('2026-12-08')).items).toEqual([
      { id, text: 'Renew domain', done: true, carriedFrom: '2026-12-05', templateItemId: null, preview: false },
    ]);
    expect((await view('2026-12-07')).items).toEqual([
      { id, text: 'Renew domain', done: false, carriedFrom: '2026-12-05', templateItemId: null, preview: false },
    ]);
    expect(await texts('2026-12-09')).toEqual([]);
  });

  it('clears the tick when done is false', async () => {
    const id = await addItem('2026-12-08', 'Gym');
    await agent.patch(`/api/checklist/day-items/${id}`).send({ done: true, on: '2026-12-08' });
    const res = await agent.patch(`/api/checklist/day-items/${id}`).send({ done: false });
    expect(res.status).toBe(200);
    expect(res.body.done).toBe(false);
    expect((await view('2026-12-08')).items).toEqual([
      { id, text: 'Gym', done: false, carriedFrom: null, templateItemId: null, preview: false },
    ]);
  });

  it('changes the text and leaves the tick unchanged', async () => {
    const id = await addItem('2026-12-08', 'Gym');
    await agent.patch(`/api/checklist/day-items/${id}`).send({ done: true, on: '2026-12-08' });
    const res = await agent.patch(`/api/checklist/day-items/${id}`).send({ text: 'Swim' });
    expect(res.body).toEqual({ id, text: 'Swim', done: true, carriedFrom: null, templateItemId: null, preview: false });
  });

  it('answers 404 for an unknown id', async () => {
    const res = await agent.patch(`/api/checklist/day-items/${someId}`).send({ done: true });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'not_found' });
  });

  it('answers 400 for an id that is not a uuid, bad text, a bad flag and a bad day', async () => {
    const id = await addItem('2026-12-08', 'Gym');
    expect((await agent.patch('/api/checklist/day-items/not-a-uuid').send({ done: true })).status).toBe(400);
    expect((await agent.patch(`/api/checklist/day-items/${id}`).send({ text: '' })).status).toBe(400);
    expect((await agent.patch(`/api/checklist/day-items/${id}`).send({ text: 'x'.repeat(201) })).status).toBe(400);
    expect((await agent.patch(`/api/checklist/day-items/${id}`).send({ done: 'yes' })).status).toBe(400);
    expect((await agent.patch(`/api/checklist/day-items/${id}`).send({ done: true, on: '2026-02-30' })).status).toBe(
      400,
    );
  });

  it('leaves the item alone on an empty patch', async () => {
    const id = await addItem('2026-12-08', 'Gym');
    const res = await agent.patch(`/api/checklist/day-items/${id}`).send({});
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id, text: 'Gym', done: false, carriedFrom: null, templateItemId: null, preview: false });
  });
});

describe('DELETE /api/checklist/day-items/:id', () => {
  it('removes the item from every day view', async () => {
    const id = await addItem('2026-12-05', 'Renew domain');
    expect(await texts('2026-12-08')).toEqual(['Renew domain']);
    const res = await agent.delete(`/api/checklist/day-items/${id}`);
    expect(res.status).toBe(204);
    expect(await texts('2026-12-05')).toEqual([]);
    expect(await texts('2026-12-08')).toEqual([]);
  });

  it('answers 404 for an unknown id and 400 for a bad id', async () => {
    const res = await agent.delete(`/api/checklist/day-items/${someId}`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'not_found' });
    expect((await agent.delete('/api/checklist/day-items/nope')).status).toBe(400);
  });
});

describe('PUT /api/checklist/days/:date/note', () => {
  it('stores the note and returns it with that day only', async () => {
    const res = await agent.put('/api/checklist/days/2026-12-08/note').send({ body: 'Call the bank' });
    expect(res.status).toBe(200);
    expect((await view('2026-12-08')).note).toBe('Call the bank');
    expect((await view('2026-12-09')).note).toBe('');
  });

  it('replaces the note on a second save and keeps one row', async () => {
    await agent.put('/api/checklist/days/2026-12-08/note').send({ body: 'First' });
    await agent.put('/api/checklist/days/2026-12-08/note').send({ body: 'Second' });
    expect((await view('2026-12-08')).note).toBe('Second');
    expect(await deps.db.select().from(dayNotes).where(eq(dayNotes.date, '2026-12-08'))).toHaveLength(1);
  });

  it('deletes the note when the body is empty', async () => {
    await agent.put('/api/checklist/days/2026-12-08/note').send({ body: 'Something' });
    const res = await agent.put('/api/checklist/days/2026-12-08/note').send({ body: '' });
    expect(res.status).toBe(200);
    expect((await view('2026-12-08')).note).toBe('');
    expect(await deps.db.select().from(dayNotes)).toHaveLength(0);
  });

  it('accepts an empty note for a day that has none', async () => {
    expect((await agent.put('/api/checklist/days/2026-12-08/note').send({ body: '' })).status).toBe(200);
  });

  it('accepts 5000 characters and rejects 5001', async () => {
    expect((await agent.put('/api/checklist/days/2026-12-08/note').send({ body: 'x'.repeat(5000) })).status).toBe(200);
    expect((await agent.put('/api/checklist/days/2026-12-08/note').send({ body: 'x'.repeat(5001) })).status).toBe(400);
  });

  it('rejects a missing body and an invalid date', async () => {
    expect((await agent.put('/api/checklist/days/2026-12-08/note').send({})).status).toBe(400);
    expect((await agent.put('/api/checklist/days/2026-99-99/note').send({ body: 'x' })).status).toBe(400);
  });
});

describe('without a session', () => {
  it.each([
    ['get', '/api/checklist/days/2026-12-08'],
    ['post', '/api/checklist/days/2026-12-08/items'],
    ['post', '/api/checklist/days/2026-12-08/reorder'],
    ['put', '/api/checklist/days/2026-12-08/note'],
    ['patch', `/api/checklist/day-items/${someId}`],
    ['delete', `/api/checklist/day-items/${someId}`],
  ] as const)('answers 401 on %s %s', async (method, path) => {
    const res = await request(app)[method](path).send({});
    expect(res.status).toBe(401);
  });
});
