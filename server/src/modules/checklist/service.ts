import type { DayItemPatch, DayItemView, DayView } from '@board/shared';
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
    for (const { templateItemId, text } of due) {
      if (planned.has(templateItemId)) continue;
      items.push({
        id: `preview:${templateItemId}`,
        text,
        done: false,
        carriedFrom: null,
        templateItemId,
        preview: true,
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
 * because the response has no day to measure against. A dropped to-do is gone.
 */
export async function patchDayItem(db: Db, id: string, patch: DayItemPatch, today: string): Promise<DayItemView> {
  const { text, done, on } = patch;
  const set: Partial<typeof dayItems.$inferInsert> = {};
  if (text !== undefined) set.text = text;
  if (done !== undefined) set.completedOn = done ? (on ?? today) : null;
  const live = and(eq(dayItems.id, id), isNull(dayItems.droppedAt));
  const [row] =
    Object.keys(set).length === 0
      ? await db.select().from(dayItems).where(live)
      : await db.update(dayItems).set(set).where(live).returning();
  if (!row) throw new HttpError(404, 'not_found');
  return viewOf(row);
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
