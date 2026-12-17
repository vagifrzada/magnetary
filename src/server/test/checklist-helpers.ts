import type { DayItemView, DayView, TemplateCreate, TemplateDetailView } from '@magnetary/shared';
import { asc, eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import type { Db } from '../src/db/client';
import { dayItems } from '../src/modules/checklist/schema';
import { assertTestDatabase } from './db-guard';
import type { loggedInAgent } from './helpers';

type Agent = Awaited<ReturnType<typeof loggedInAgent>>;

export const MORNING: TemplateCreate = {
  name: 'Morning routine',
  schedule: { kind: 'daily' },
  items: ['Stretch', 'Water the plants'],
};

export const WEEKEND: TemplateCreate = {
  name: 'Weekend chores',
  schedule: { kind: 'weekends' },
  items: ['Laundry'],
};

/** Creates a template through the API and answers its detail. */
export async function addTemplate(agent: Agent, body: TemplateCreate = MORNING): Promise<TemplateDetailView> {
  const res = await agent.post('/api/checklist/templates').send(body);
  if (res.status !== 201) throw new Error(`Adding a template failed with ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body as TemplateDetailView;
}

/** The items `GET /api/checklist/days/:date` shows. */
export async function itemsOn(agent: Agent, date: string): Promise<DayItemView[]> {
  const res = await agent.get(`/api/checklist/days/${date}`);
  if (res.status !== 200) throw new Error(`Reading ${date} failed with ${res.status}: ${JSON.stringify(res.body)}`);
  return (res.body as DayView).items;
}

/** The raw `day_items` rows created for `date`, dropped ones included, in position order. */
export function storedRows(db: Db, date: string) {
  return db.select().from(dayItems).where(eq(dayItems.createdFor, date)).orderBy(asc(dayItems.position));
}

/** Forgets every stored day, as if nobody had read or changed a list yet; templates stay. */
export async function forgetStoredDays(db: Db): Promise<void> {
  assertTestDatabase(String((db as Db & { $client: Pool }).$client.options.connectionString));
  await db.delete(dayItems);
}
