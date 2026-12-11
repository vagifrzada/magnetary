import {
  activeFromOnCreate,
  activeFromOnSwitchOn,
  addDays,
  type DaySchedule,
  type TemplateCreate,
  type TemplateDetailView,
  type TemplateItemCreate,
  type TemplateItemPatch,
  type TemplateItemView,
  type TemplatePatch,
  type TemplateView,
} from '@board/shared';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { Db } from '../../db/client';
import { HttpError } from '../../errors';
import { ensureDay } from './lists';
import { checklistTemplateItems, checklistTemplates } from './schema';

/** The database or an open transaction on it. */
type Executor = Db | Parameters<Parameters<Db['transaction']>[0]>[0];
type TemplateRow = typeof checklistTemplates.$inferSelect;
type ItemRow = typeof checklistTemplateItems.$inferSelect;

const toItemView = (row: ItemRow): TemplateItemView => ({
  id: row.id,
  text: row.text,
  activeFrom: row.activeFrom,
  archived: row.archivedAt !== null,
});

const toTemplateView = (row: TemplateRow, itemCount: number): TemplateView => ({
  id: row.id,
  name: row.name,
  schedule: row.schedule,
  on: row.activeFrom !== null,
  activeFrom: row.activeFrom,
  archived: row.archivedAt !== null,
  itemCount,
});

/** Stores today's list from the templates as they are, so a change made now never rewrites it. */
const keepToday = (db: Db, today: string) => ensureDay(db, today, today, 'read');

const later = (a: string, b: string): string => (a > b ? a : b);

const sameSchedule = (a: DaySchedule, b: DaySchedule): boolean =>
  a.kind === b.kind && (a.kind !== 'days' || (b.kind === 'days' && a.days.join() === b.days.join()));

/** Locks the template row so item positions and starts change one request at a time. */
async function lockTemplate(tx: Executor, id: string): Promise<TemplateRow> {
  const [row] = await tx.select().from(checklistTemplates).where(eq(checklistTemplates.id, id)).for('update');
  if (!row) throw new HttpError(404, 'not_found');
  return row;
}

async function lastPosition(tx: Executor, templateId: string, except?: string): Promise<number> {
  const [row] = await tx
    .select({ last: sql<number>`coalesce(max(${checklistTemplateItems.position}), -1)::int` })
    .from(checklistTemplateItems)
    .where(
      and(
        eq(checklistTemplateItems.templateId, templateId),
        except === undefined ? undefined : sql`${checklistTemplateItems.id} <> ${except}`,
      ),
    );
  return row!.last;
}

async function detailOf(tx: Executor, row: TemplateRow): Promise<TemplateDetailView> {
  const items = await tx
    .select()
    .from(checklistTemplateItems)
    .where(eq(checklistTemplateItems.templateId, row.id))
    .orderBy(
      asc(sql`(${checklistTemplateItems.archivedAt} is not null)`),
      asc(checklistTemplateItems.position),
      asc(checklistTemplateItems.createdAt),
    );
  return {
    ...toTemplateView(row, items.filter((item) => item.archivedAt === null).length),
    items: items.map(toItemView),
  };
}

/** Oldest first; archived templates only when `all`. */
export async function listTemplates(db: Db, all: boolean): Promise<TemplateView[]> {
  const rows = await db
    .select()
    .from(checklistTemplates)
    .where(all ? undefined : isNull(checklistTemplates.archivedAt))
    .orderBy(asc(checklistTemplates.createdAt), asc(checklistTemplates.id));
  const counts = await db
    .select({ templateId: checklistTemplateItems.templateId, count: sql<number>`count(*)::int` })
    .from(checklistTemplateItems)
    .where(isNull(checklistTemplateItems.archivedAt))
    .groupBy(checklistTemplateItems.templateId);
  const countOf = new Map(counts.map((row) => [row.templateId, row.count]));
  return rows.map((row) => toTemplateView(row, countOf.get(row.id) ?? 0));
}

export async function getTemplate(db: Db, id: string): Promise<TemplateDetailView> {
  const [row] = await db.select().from(checklistTemplates).where(eq(checklistTemplates.id, id));
  if (!row) throw new HttpError(404, 'not_found');
  return detailOf(db, row);
}

/** Starts today, so a schedule that matches today adds the template's items to today's list. */
export async function createTemplate(db: Db, today: string, body: TemplateCreate): Promise<TemplateDetailView> {
  await keepToday(db, today);
  const activeFrom = activeFromOnCreate('day', today);
  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(checklistTemplates)
      .values({ name: body.name, schedule: body.schedule, activeFrom })
      .returning();
    if (body.items.length > 0) {
      await tx
        .insert(checklistTemplateItems)
        .values(body.items.map((text, position) => ({ templateId: row!.id, text, position, activeFrom })));
    }
    return detailOf(tx, row!);
  });
  await keepToday(db, today);
  return created;
}

/**
 * Archived templates take no change but restoring. A new schedule, or a restore, moves a switched-on template's start
 * to tomorrow at the earliest so today's list is not rewritten.
 */
export async function patchTemplate(
  db: Db,
  today: string,
  id: string,
  patch: TemplatePatch,
): Promise<TemplateDetailView> {
  await keepToday(db, today);
  return db.transaction(async (tx) => {
    const row = await lockTemplate(tx, id);
    const archived = row.archivedAt !== null;
    if (archived && patch.archived !== false) throw new HttpError(409, 'template_archived');

    const set: PgUpdateSetSource<typeof checklistTemplates> = {};
    if (patch.name !== undefined) set.name = patch.name;
    if (patch.schedule !== undefined) set.schedule = patch.schedule;
    if (archived && patch.archived === false) set.archivedAt = null;
    if (!archived && patch.archived === true) set.archivedAt = sql`now()`;

    let activeFrom = row.activeFrom;
    if (patch.on === false) activeFrom = null;
    else if (patch.on === true && activeFrom === null) activeFrom = activeFromOnSwitchOn('day', today);
    const schedulePatched = patch.schedule !== undefined && !sameSchedule(patch.schedule, row.schedule);
    if ((schedulePatched || (archived && patch.archived === false)) && activeFrom !== null) {
      activeFrom = later(activeFrom, addDays(today, 1));
    }
    if (activeFrom !== row.activeFrom) set.activeFrom = activeFrom;

    if (Object.keys(set).length === 0) return detailOf(tx, row);
    const [updated] = await tx.update(checklistTemplates).set(set).where(eq(checklistTemplates.id, id)).returning();
    return detailOf(tx, updated!);
  });
}

/** Goes last and starts tomorrow. */
export async function addTemplateItem(
  db: Db,
  today: string,
  templateId: string,
  body: TemplateItemCreate,
): Promise<TemplateItemView> {
  await keepToday(db, today);
  return db.transaction(async (tx) => {
    const template = await lockTemplate(tx, templateId);
    if (template.archivedAt !== null) throw new HttpError(409, 'template_archived');
    const [row] = await tx
      .insert(checklistTemplateItems)
      .values({
        templateId,
        text: body.text,
        position: (await lastPosition(tx, templateId)) + 1,
        activeFrom: addDays(today, 1),
      })
      .returning();
    return toItemView(row!);
  });
}

/** Restoring an archived item moves it last and starts it tomorrow at the earliest; a text change moves nothing. */
export async function patchTemplateItem(
  db: Db,
  today: string,
  id: string,
  patch: TemplateItemPatch,
): Promise<TemplateItemView> {
  await keepToday(db, today);
  return db.transaction(async (tx) => {
    const [found] = await tx
      .select({ templateId: checklistTemplateItems.templateId })
      .from(checklistTemplateItems)
      .where(eq(checklistTemplateItems.id, id));
    if (!found) throw new HttpError(404, 'not_found');
    const template = await lockTemplate(tx, found.templateId);
    if (template.archivedAt !== null) throw new HttpError(409, 'template_archived');
    const [item] = await tx.select().from(checklistTemplateItems).where(eq(checklistTemplateItems.id, id));
    if (!item) throw new HttpError(404, 'not_found');

    const set: PgUpdateSetSource<typeof checklistTemplateItems> = {};
    if (patch.text !== undefined) set.text = patch.text;
    if (patch.archived === true && item.archivedAt === null) set.archivedAt = sql`now()`;
    if (patch.archived === false && item.archivedAt !== null) {
      set.archivedAt = null;
      set.position = (await lastPosition(tx, template.id, id)) + 1;
      set.activeFrom = later(item.activeFrom, addDays(today, 1));
    }
    if (Object.keys(set).length === 0) return toItemView(item);
    const [updated] = await tx
      .update(checklistTemplateItems)
      .set(set)
      .where(eq(checklistTemplateItems.id, id))
      .returning();
    return toItemView(updated!);
  });
}

/** `ids` must be exactly the template's items that are not archived. */
export async function reorderTemplateItems(db: Db, today: string, templateId: string, ids: string[]): Promise<void> {
  await keepToday(db, today);
  await db.transaction(async (tx) => {
    await lockTemplate(tx, templateId);
    const own = await tx
      .select({ id: checklistTemplateItems.id })
      .from(checklistTemplateItems)
      .where(and(eq(checklistTemplateItems.templateId, templateId), isNull(checklistTemplateItems.archivedAt)));
    const ownIds = new Set(own.map((item) => item.id));
    if (ids.length !== ownIds.size || new Set(ids).size !== ids.length || ids.some((id) => !ownIds.has(id))) {
      throw new HttpError(400, 'invalid_reorder');
    }
    for (const [position, id] of ids.entries()) {
      await tx.update(checklistTemplateItems).set({ position }).where(eq(checklistTemplateItems.id, id));
    }
  });
}
