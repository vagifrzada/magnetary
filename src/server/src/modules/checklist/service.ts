import {
  keepSubItemTicks,
  tickAll,
  tickSubItem,
  untickedSubItems,
  type DayItemPatch,
  type DayItemView,
  type DayView,
} from '@magnetary/shared';
import { and, asc, eq, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { HttpError } from '../../errors';
import { mine, type Scope } from '../scope';
import { dayView } from './dayview';
import { ensureDay } from './lists';
import { dayItems, dayNotes } from './schema';

type DayItemRow = typeof dayItems.$inferSelect;

const viewOf = (row: DayItemRow): DayItemView => ({
  id: row.id,
  text: row.text,
  done: row.completedOn !== null,
  carriedFrom: null,
  templateItemId: row.templateItemId,
  preview: false,
  ...(row.subItems.length > 0 ? { subItems: row.subItems } : {}),
});

/**
 * The checklist and note of one day, as `GET /days/:date` answers it. Reading today stores its template to-dos; a
 * future day only previews them, after its stored to-dos, except those already stored or dropped there.
 */
export async function dayFor(scope: Scope, date: string, today: string): Promise<DayView> {
  const { state, due } = await ensureDay(scope, date, today, 'read');
  const rows = await scope.db
    .select()
    .from(dayItems)
    .where(and(mine(dayItems, scope), lte(dayItems.createdFor, date)))
    .orderBy(asc(dayItems.position), asc(dayItems.createdAt), asc(dayItems.id));
  const [note] = await scope.db
    .select()
    .from(dayNotes)
    .where(and(mine(dayNotes, scope), eq(dayNotes.date, date)));
  const items = dayView(
    rows.filter((row) => row.droppedAt === null && row.archivedFor === null),
    date,
    today,
  );
  // Archived rows still count as stored, so a future day previews no template to-do that was archived there.
  const archived = rows
    .filter((row) => row.droppedAt === null && row.archivedFor === date)
    .map((row) => ({ ...viewOf(row), done: row.completedOn === date, carriedFrom: row.createdFor === date ? null : row.createdFor }));
  if (state === 'future') {
    const planned = new Set(rows.filter((row) => row.createdFor === date).map((row) => row.templateItemId));
    for (const { templateItemId, text, subItems } of due) {
      if (planned.has(templateItemId)) continue;
      items.push({
        id: `preview:${templateItemId}`,
        text,
        done: false,
        carriedFrom: null,
        templateItemId,
        preview: true,
        ...(subItems.length > 0 ? { subItems: untickedSubItems(subItems) } : {}),
      });
    }
  }
  return { date, items, archived, note: note?.body ?? '', noteUpdatedAt: note?.updatedAt.toISOString() ?? null };
}

/**
 * Stores the day's template to-dos first, then adds the one-off to-do last. With a client `id`, a repeat of the same
 * request (same day and text) answers the stored to-do with `created: false`; an id held with other contents, or by
 * another user, is 409 `id_conflict`.
 */
export async function addOneOff(
  scope: Scope,
  date: string,
  today: string,
  text: string,
  id?: string,
): Promise<{ view: DayItemView; created: boolean }> {
  const replay = async (): Promise<{ view: DayItemView; created: boolean } | null> => {
    if (id === undefined) return null;
    const [existing] = await scope.db
      .select()
      .from(dayItems)
      .where(and(mine(dayItems, scope), eq(dayItems.id, id)));
    if (!existing) return null;
    if (existing.text !== text || existing.createdFor !== date || existing.templateItemId !== null) {
      throw new HttpError(409, 'id_conflict');
    }
    return { view: viewOf(existing), created: false };
  };
  const repeated = await replay();
  if (repeated) return repeated;
  await ensureDay(scope, date, today, 'act');
  const [row] = await scope.db
    .insert(dayItems)
    .values({
      ...(id === undefined ? {} : { id }),
      userId: scope.userId,
      createdFor: date,
      text,
      position: sql`(select coalesce(max(${dayItems.position}), -1) + 1 from ${dayItems} where ${dayItems.userId} = ${scope.userId} and ${dayItems.createdFor} = ${date})`,
    })
    .onConflictDoNothing({ target: dayItems.id })
    .returning();
  if (row) return { view: viewOf(row), created: true };
  // A twin request won the race, or another user holds the id.
  const twin = await replay();
  if (!twin) throw new HttpError(409, 'id_conflict');
  return twin;
}

/**
 * Answers the item as it looks once ticked or edited: done means ticked on any day, and it is not shown as carried
 * because the response has no day to measure against. A dropped to-do is gone. Ticking a to-do ticks all its
 * sub-items; ticking a sub-item ticks the to-do once every sub-item is ticked, and unticking one unticks the to-do.
 */
export async function patchDayItem(scope: Scope, id: string, patch: DayItemPatch, today: string): Promise<DayItemView> {
  const { text, subItems, done, on, sub } = patch;
  return scope.db.transaction(async (tx) => {
    const live = and(mine(dayItems, scope), eq(dayItems.id, id), isNull(dayItems.droppedAt), isNull(dayItems.archivedFor));
    const [row] = await tx.select().from(dayItems).where(live).for('update');
    if (!row) throw new HttpError(404, 'not_found');

    const tickedOn = on ?? today;
    let subs = row.subItems;
    let completedOn = row.completedOn;
    if (subItems !== undefined) subs = keepSubItemTicks(row.subItems, subItems);
    if (sub !== undefined) {
      const ticked = tickSubItem(subs, sub, done!);
      if (!ticked) throw new HttpError(404, 'not_found');
      subs = ticked;
    } else if (done !== undefined) {
      completedOn = done ? tickedOn : null;
      subs = tickAll(subs, done);
    }
    // A to-do with sub-items is done exactly while all of them are.
    if (subs.length > 0 && (sub !== undefined || subItems !== undefined)) {
      const allDone = subs.every((item) => item.done);
      if (allDone && completedOn === null) completedOn = tickedOn;
      if (!allDone) completedOn = null;
    }

    const set: Partial<typeof dayItems.$inferInsert> = {};
    if (text !== undefined && text !== row.text) set.text = text;
    if (JSON.stringify(subs) !== JSON.stringify(row.subItems)) set.subItems = subs;
    if (completedOn !== row.completedOn) {
      set.completedOn = completedOn;
      // The tick's moment: kept while it stays ticked, even when the day it counts for moves.
      if (row.completedOn === null) set.completedAt = scope.clock.now();
      if (completedOn === null) set.completedAt = null;
    }
    if (Object.keys(set).length === 0) return viewOf(row);
    const [updated] = await tx.update(dayItems).set(set).where(live).returning();
    return viewOf(updated!);
  });
}

/**
 * A template to-do is marked dropped, so its template never stores it again; a one-off to-do is deleted. A dropped
 * to-do is already gone.
 */
export async function removeDayItem(scope: Scope, id: string): Promise<void> {
  const dropped = await scope.db
    .update(dayItems)
    .set({ droppedAt: sql`now()`, archivedFor: null })
    .where(
      and(mine(dayItems, scope), eq(dayItems.id, id), isNull(dayItems.droppedAt), isNotNull(dayItems.templateItemId)),
    )
    .returning({ id: dayItems.id });
  if (dropped.length > 0) return;
  const deleted = await scope.db
    .delete(dayItems)
    .where(and(mine(dayItems, scope), eq(dayItems.id, id), isNull(dayItems.templateItemId)))
    .returning({ id: dayItems.id });
  if (deleted.length === 0) throw new HttpError(404, 'not_found');
}

/**
 * Archive checklist: every to-do the day shows (its own and the carried ones) is put away under that day. They leave
 * every day, Home and carrying; a template never stores them again (their rows still count as stored), and Fill from
 * template brings its own back. Answers how many were archived.
 */
export async function archiveDay(scope: Scope, date: string, today: string): Promise<number> {
  await ensureDay(scope, date, today, 'act');
  const ids = (await dayFor(scope, date, today)).items.filter((item) => !item.preview).map((item) => item.id);
  if (ids.length === 0) return 0;
  const archived = await scope.db
    .update(dayItems)
    .set({ archivedFor: date })
    .where(
      and(mine(dayItems, scope), inArray(dayItems.id, ids), isNull(dayItems.droppedAt), isNull(dayItems.archivedFor)),
    )
    .returning({ id: dayItems.id });
  return archived.length;
}

/** Brings the day's archived to-dos back as they were, ticks included. Answers how many came back. */
export async function restoreDay(scope: Scope, date: string): Promise<number> {
  const restored = await scope.db
    .update(dayItems)
    .set({ archivedFor: null })
    .where(and(mine(dayItems, scope), eq(dayItems.archivedFor, date), isNull(dayItems.droppedAt)))
    .returning({ id: dayItems.id });
  return restored.length;
}

/**
 * Deletes the day's archived to-dos for good, as the trash on a row would: a template's to-do is marked dropped, so its
 * template never stores it again; a one-off to-do is deleted.
 */
export async function deleteArchived(scope: Scope, date: string): Promise<void> {
  await scope.db.transaction(async (tx) => {
    const archived = and(mine(dayItems, scope), eq(dayItems.archivedFor, date), isNull(dayItems.droppedAt));
    await tx
      .update(dayItems)
      .set({ droppedAt: sql`now()`, archivedFor: null })
      .where(and(archived, isNotNull(dayItems.templateItemId)));
    await tx.delete(dayItems).where(and(archived, isNull(dayItems.templateItemId)));
  });
}

/**
 * The id of the day's stored to-do for a template item, storing the day first: this is how a preview is ticked or
 * removed. 404 when the item is not planned that day, or was dropped from it.
 */
export async function storedTemplateRow(
  scope: Scope,
  date: string,
  today: string,
  templateItemId: string,
): Promise<string> {
  await ensureDay(scope, date, today, 'act');
  const [row] = await scope.db
    .select({ id: dayItems.id })
    .from(dayItems)
    .where(
      and(
        mine(dayItems, scope),
        eq(dayItems.createdFor, date),
        eq(dayItems.templateItemId, templateItemId),
        isNull(dayItems.droppedAt),
        isNull(dayItems.archivedFor),
      ),
    );
  if (!row) throw new HttpError(404, 'not_found');
  return row.id;
}
