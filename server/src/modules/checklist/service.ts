import type { DayItemPatch, DayItemView, DayView, SubItemView } from '@magnetary/shared';
import { and, asc, eq, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { HttpError } from '../../errors';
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
export async function dayFor(db: Db, date: string, today: string): Promise<DayView> {
  const { state, due } = await ensureDay(db, date, today, 'read');
  const rows = await db
    .select()
    .from(dayItems)
    .where(lte(dayItems.createdFor, date))
    .orderBy(asc(dayItems.position), asc(dayItems.createdAt), asc(dayItems.id));
  const [note] = await db.select().from(dayNotes).where(eq(dayNotes.date, date));
  const items = dayView(
    rows.filter((row) => row.droppedAt === null),
    date,
    today,
  );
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
        ...(subItems.length > 0 ? { subItems: subItems.map((sub) => ({ text: sub, done: false })) } : {}),
      });
    }
  }
  return { date, items, note: note?.body ?? '' };
}

/** Stores the day's template to-dos first, then adds the one-off to-do last. */
export async function addOneOff(db: Db, date: string, today: string, text: string): Promise<DayItemView> {
  await ensureDay(db, date, today, 'act');
  const [row] = await db
    .insert(dayItems)
    .values({
      createdFor: date,
      text,
      position: sql`(select coalesce(max(${dayItems.position}), -1) + 1 from ${dayItems} where ${dayItems.createdFor} = ${date})`,
    })
    .returning();
  return viewOf(row!);
}

/**
 * Answers the item as it looks once ticked or edited: done means ticked on any day, and it is not shown as carried
 * because the response has no day to measure against. A dropped to-do is gone. Ticking a to-do ticks all its
 * sub-items; ticking a sub-item ticks the to-do once every sub-item is ticked, and unticking one unticks the to-do.
 */
export async function patchDayItem(db: Db, id: string, patch: DayItemPatch, today: string): Promise<DayItemView> {
  const { text, subItems, done, on, sub } = patch;
  return db.transaction(async (tx) => {
    const live = and(eq(dayItems.id, id), isNull(dayItems.droppedAt));
    const [row] = await tx.select().from(dayItems).where(live).for('update');
    if (!row) throw new HttpError(404, 'not_found');

    const tickedOn = on ?? today;
    let subs = row.subItems;
    let completedOn = row.completedOn;
    if (subItems !== undefined) subs = keepTicks(row.subItems, subItems);
    if (sub !== undefined) {
      if (sub >= subs.length) throw new HttpError(404, 'not_found');
      subs = subs.map((item, i) => (i === sub ? { ...item, done: done! } : item));
    } else if (done !== undefined) {
      completedOn = done ? tickedOn : null;
      subs = subs.map((item) => ({ ...item, done }));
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
    if (completedOn !== row.completedOn) set.completedOn = completedOn;
    if (Object.keys(set).length === 0) return viewOf(row);
    const [updated] = await tx.update(dayItems).set(set).where(live).returning();
    return viewOf(updated!);
  });
}

/** The new sub-items, each kept one taking the tick of an old one with the same text, in order. */
function keepTicks(old: readonly SubItemView[], texts: readonly string[]): SubItemView[] {
  const unused = [...old];
  return texts.map((text) => {
    const at = unused.findIndex((item) => item.text === text);
    const done = at >= 0 && unused.splice(at, 1)[0]!.done;
    return { text, done };
  });
}

/**
 * A template to-do is marked dropped, so its template never stores it again; a one-off to-do is deleted. A dropped
 * to-do is already gone.
 */
export async function removeDayItem(db: Db, id: string): Promise<void> {
  const dropped = await db
    .update(dayItems)
    .set({ droppedAt: sql`now()` })
    .where(and(eq(dayItems.id, id), isNull(dayItems.droppedAt), isNotNull(dayItems.templateItemId)))
    .returning({ id: dayItems.id });
  if (dropped.length > 0) return;
  const deleted = await db
    .delete(dayItems)
    .where(and(eq(dayItems.id, id), isNull(dayItems.templateItemId)))
    .returning({ id: dayItems.id });
  if (deleted.length === 0) throw new HttpError(404, 'not_found');
}

/**
 * Deletes every to-do the day shows, each as its own trash would: the day is stored first, so its template to-dos drop
 * off it and the days after still get them; a one-off, its own or carried over, goes.
 */
export async function clearDay(db: Db, date: string, today: string): Promise<void> {
  await ensureDay(db, date, today, 'act');
  for (const item of (await dayFor(db, date, today)).items) {
    try {
      await removeDayItem(db, item.id);
    } catch (error) {
      // Gone already, by another tab say.
      if (!(error instanceof HttpError && error.status === 404)) throw error;
    }
  }
}

/**
 * The id of the day's stored to-do for a template item, storing the day first: this is how a preview is ticked or
 * removed. 404 when the item is not planned that day, or was dropped from it.
 */
export async function storedTemplateRow(db: Db, date: string, today: string, templateItemId: string): Promise<string> {
  await ensureDay(db, date, today, 'act');
  const [row] = await db
    .select({ id: dayItems.id })
    .from(dayItems)
    .where(and(eq(dayItems.createdFor, date), eq(dayItems.templateItemId, templateItemId), isNull(dayItems.droppedAt)));
  if (!row) throw new HttpError(404, 'not_found');
  return row.id;
}
