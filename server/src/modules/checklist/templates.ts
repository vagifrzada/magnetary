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
  templateItemParts,
  type TemplatePatch,
  type TemplateView,
  sameSubItems,
  toSubItemNodes,
} from '@magnetary/shared';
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
  ...(row.subItems.length > 0 ? { subItems: toSubItemNodes(row.subItems) } : {}),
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

/** Compares `days` lists as written, which is enough because `ChosenDays` is always ascending. */
const sameSchedule = (a: DaySchedule, b: DaySchedule): boolean =>
  a.kind === b.kind && (a.kind !== 'days' || (b.kind === 'days' && a.days.join() === b.days.join()));

/** Locks the template row so item positions and starts change one request at a time. */
async function lockTemplate(tx: Executor, id: string): Promise<TemplateRow> {
  const [row] = await tx.select().from(checklistTemplates).where(eq(checklistTemplates.id, id)).for('update');
  if (!row || row.deletedAt !== null) throw new HttpError(404, 'not_found');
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
    .where(and(eq(checklistTemplateItems.templateId, row.id), isNull(checklistTemplateItems.deletedAt)))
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
    .where(and(isNull(checklistTemplates.deletedAt), all ? undefined : isNull(checklistTemplates.archivedAt)))
    .orderBy(asc(checklistTemplates.createdAt), asc(checklistTemplates.id));
  const counts = await db
    .select({ templateId: checklistTemplateItems.templateId, count: sql<number>`count(*)::int` })
    .from(checklistTemplateItems)
    .where(and(isNull(checklistTemplateItems.archivedAt), isNull(checklistTemplateItems.deletedAt)))
    .groupBy(checklistTemplateItems.templateId);
  const countOf = new Map(counts.map((row) => [row.templateId, row.count]));
  return rows.map((row) => toTemplateView(row, countOf.get(row.id) ?? 0));
}

export async function getTemplate(db: Db, id: string): Promise<TemplateDetailView> {
  const [row] = await db.select().from(checklistTemplates).where(eq(checklistTemplates.id, id));
  if (!row || row.deletedAt !== null) throw new HttpError(404, 'not_found');
  return detailOf(db, row);
}

/**
 * What a repeated create with a known id answers: the stored template if the body matches it, else 409 `id_conflict`.
 * Null when the body has no id or nothing is stored under it.
 */
async function replayTemplate(db: Db, body: TemplateCreate): Promise<TemplateDetailView | null> {
  if (!body.id) return null;
  const [row] = await db.select().from(checklistTemplates).where(eq(checklistTemplates.id, body.id));
  if (!row) return null;
  if (row.deletedAt !== null) throw new HttpError(409, 'id_conflict');
  const view = await detailOf(db, row);
  const sameItems =
    view.items.length === body.items.length &&
    view.items.every((item, i) => {
      const sent = templateItemParts(body.items[i]!);
      return item.text === sent.text && sameSubItems(item.subItems ?? [], sent.subItems);
    });
  if (row.name !== body.name || !sameSchedule(row.schedule, body.schedule) || !sameItems) {
    throw new HttpError(409, 'id_conflict');
  }
  return view;
}

/**
 * Starts today, so a schedule that matches today adds the template's items to today's list. `created` is false when
 * the same id was posted before with the same body.
 */
export async function createTemplate(
  db: Db,
  today: string,
  body: TemplateCreate,
): Promise<{ view: TemplateDetailView; created: boolean }> {
  const repeated = await replayTemplate(db, body);
  if (repeated) return { view: repeated, created: false };
  await keepToday(db, today);
  const activeFrom = activeFromOnCreate('day', today);
  try {
    const view = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(checklistTemplates)
        .values({ id: body.id, name: body.name, schedule: body.schedule, activeFrom })
        .onConflictDoNothing({ target: checklistTemplates.id })
        .returning();
      if (!row) throw new HttpError(409, 'id_conflict');
      if (body.items.length > 0) {
        await tx.insert(checklistTemplateItems).values(
          body.items.map((item, position) => ({
            templateId: row.id,
            ...templateItemParts(item),
            position,
            activeFrom,
          })),
        );
      }
      return detailOf(tx, row);
    });
    await keepToday(db, today);
    return { view, created: true };
  } catch (error) {
    // A twin request with the same id won the race between the check above and the insert.
    if (body.id && error instanceof HttpError && error.code === 'id_conflict') {
      const twin = await replayTemplate(db, body);
      if (twin) return { view: twin, created: false };
    }
    throw error;
  }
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

/**
 * What a repeated item create with a known id answers: the stored item if it is in the same template with the same
 * text, else 409 `id_conflict`. Null when the body has no id or nothing is stored under it.
 */
async function replayItem(db: Db, templateId: string, body: TemplateItemCreate): Promise<TemplateItemView | null> {
  if (!body.id) return null;
  const [row] = await db.select().from(checklistTemplateItems).where(eq(checklistTemplateItems.id, body.id));
  if (!row) return null;
  if (
    row.deletedAt !== null ||
    row.templateId !== templateId ||
    row.text !== body.text ||
    !sameSubItems(toSubItemNodes(row.subItems), body.subItems ?? [])
  ) {
    throw new HttpError(409, 'id_conflict');
  }
  return toItemView(row);
}

/** Goes last and starts tomorrow. `created` is false when the same id was posted before with the same body. */
export async function addTemplateItem(
  db: Db,
  today: string,
  templateId: string,
  body: TemplateItemCreate,
): Promise<{ view: TemplateItemView; created: boolean }> {
  const repeated = await replayItem(db, templateId, body);
  if (repeated) return { view: repeated, created: false };
  await keepToday(db, today);
  try {
    const view = await db.transaction(async (tx) => {
      const template = await lockTemplate(tx, templateId);
      if (template.archivedAt !== null) throw new HttpError(409, 'template_archived');
      const [row] = await tx
        .insert(checklistTemplateItems)
        .values({
          id: body.id,
          templateId,
          text: body.text,
          subItems: body.subItems ?? [],
          position: (await lastPosition(tx, templateId)) + 1,
          activeFrom: addDays(today, 1),
        })
        .onConflictDoNothing({ target: checklistTemplateItems.id })
        .returning();
      if (!row) throw new HttpError(409, 'id_conflict');
      return toItemView(row);
    });
    return { view, created: true };
  } catch (error) {
    // A twin request with the same id won the race between the check above and the insert.
    if (body.id && error instanceof HttpError && error.code === 'id_conflict') {
      const twin = await replayItem(db, templateId, body);
      if (twin) return { view: twin, created: false };
    }
    throw error;
  }
}

/** A text or sub-item change moves nothing, and like a new item it only reaches days that are not stored yet. */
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
    if (!item || item.deletedAt !== null) throw new HttpError(404, 'not_found');

    const set: PgUpdateSetSource<typeof checklistTemplateItems> = {};
    if (patch.text !== undefined) set.text = patch.text;
    if (patch.subItems !== undefined && !sameSubItems(patch.subItems, toSubItemNodes(item.subItems))) {
      set.subItems = patch.subItems;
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

/**
 * Deletes one item: it leaves the template and fills no day from now on. Today is stored first, so today's list keeps
 * it, as do the days already stored; the row stays behind `deleted_at` so those copies keep their link.
 */
export async function deleteTemplateItem(db: Db, today: string, id: string): Promise<void> {
  await keepToday(db, today);
  await db.transaction(async (tx) => {
    const [found] = await tx
      .select({ templateId: checklistTemplateItems.templateId, deletedAt: checklistTemplateItems.deletedAt })
      .from(checklistTemplateItems)
      .where(eq(checklistTemplateItems.id, id));
    if (!found || found.deletedAt !== null) throw new HttpError(404, 'not_found');
    const template = await lockTemplate(tx, found.templateId);
    if (template.archivedAt !== null) throw new HttpError(409, 'template_archived');
    await tx
      .update(checklistTemplateItems)
      .set({ deletedAt: sql`now()` })
      .where(eq(checklistTemplateItems.id, id));
  });
}

/** Deletes a template, archived or not, and so its items; like deleting an item, stored days keep their to-dos. */
export async function deleteTemplate(db: Db, today: string, id: string): Promise<void> {
  await keepToday(db, today);
  await db.transaction(async (tx) => {
    await lockTemplate(tx, id);
    await tx
      .update(checklistTemplates)
      .set({ deletedAt: sql`now()` })
      .where(eq(checklistTemplates.id, id));
  });
}

/** `ids` must be exactly the template's items that are not archived; an archived template takes no reorder. */
export async function reorderTemplateItems(db: Db, today: string, templateId: string, ids: string[]): Promise<void> {
  await keepToday(db, today);
  await db.transaction(async (tx) => {
    const template = await lockTemplate(tx, templateId);
    if (template.archivedAt !== null) throw new HttpError(409, 'template_archived');
    const own = await tx
      .select({ id: checklistTemplateItems.id })
      .from(checklistTemplateItems)
      .where(
        and(
          eq(checklistTemplateItems.templateId, templateId),
          isNull(checklistTemplateItems.archivedAt),
          isNull(checklistTemplateItems.deletedAt),
        ),
      );
    const ownIds = new Set(own.map((item) => item.id));
    if (ids.length !== ownIds.size || new Set(ids).size !== ids.length || ids.some((id) => !ownIds.has(id))) {
      throw new HttpError(400, 'invalid_reorder');
    }
    for (const [position, id] of ids.entries()) {
      await tx.update(checklistTemplateItems).set({ position }).where(eq(checklistTemplateItems.id, id));
    }
  });
}
