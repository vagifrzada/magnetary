import {
  DayItemCreate,
  DayItemPatch,
  IsoDate,
  NoteBody,
  ReorderBody,
  type DayItemView,
  type DayView,
} from '@board/shared';
import { eq, lte, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { dayItems, dayNotes } from '../db/schema';
import { HttpError } from '../errors';
import { dayView } from './dayview';

const Uuid = z.uuid();

/** Mounted at /api; owns /days/... and /day-items/... */
export function daysRouter(deps: AppDeps): Router {
  const { db, clock } = deps;
  const router = Router();

  router.get('/days/:date', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const items = await db.select().from(dayItems).where(lte(dayItems.createdFor, date));
    const [note] = await db.select().from(dayNotes).where(eq(dayNotes.date, date));
    const body: DayView = { date, items: dayView(items, date, clock.today()), note: note?.body ?? '' };
    res.json(body);
  });

  router.post('/days/:date/items', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const { text } = DayItemCreate.parse(req.body);
    const [row] = await db
      .insert(dayItems)
      .values({
        createdFor: date,
        text,
        position: sql`(select coalesce(max(${dayItems.position}), -1) + 1 from ${dayItems} where ${dayItems.createdFor} = ${date})`,
      })
      .returning();
    const body: DayItemView = { id: row!.id, text: row!.text, done: false, carriedFrom: null };
    res.status(201).json(body);
  });

  router.post('/days/:date/reorder', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const { ids } = ReorderBody.parse(req.body);
    await db.transaction(async (tx) => {
      const own = await tx.select({ id: dayItems.id }).from(dayItems).where(eq(dayItems.createdFor, date));
      const ownIds = new Set(own.map((item) => item.id));
      if (ids.length !== ownIds.size || new Set(ids).size !== ids.length || ids.some((id) => !ownIds.has(id))) {
        throw new HttpError(400, 'invalid_reorder');
      }
      for (const [position, id] of ids.entries()) {
        await tx.update(dayItems).set({ position }).where(eq(dayItems.id, id));
      }
    });
    res.status(204).end();
  });

  router.put('/days/:date/note', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const { body } = NoteBody.parse(req.body);
    if (body === '') {
      await db.delete(dayNotes).where(eq(dayNotes.date, date));
    } else {
      await db
        .insert(dayNotes)
        .values({ date, body })
        .onConflictDoUpdate({ target: dayNotes.date, set: { body, updatedAt: sql`now()` } });
    }
    res.status(204).end();
  });

  /**
   * Answers the item as it looks once ticked or edited: done means ticked on any day, and it is not shown as carried
   * because the response has no day to measure against.
   */
  router.patch('/day-items/:id', async (req, res) => {
    const id = Uuid.parse(req.params.id);
    const { text, done, on } = DayItemPatch.parse(req.body);
    const set: Partial<typeof dayItems.$inferInsert> = {};
    if (text !== undefined) set.text = text;
    if (done !== undefined) set.completedOn = done ? (on ?? clock.today()) : null;
    const [row] =
      Object.keys(set).length === 0
        ? await db.select().from(dayItems).where(eq(dayItems.id, id))
        : await db.update(dayItems).set(set).where(eq(dayItems.id, id)).returning();
    if (!row) throw new HttpError(404, 'not_found');
    const body: DayItemView = { id: row.id, text: row.text, done: row.completedOn !== null, carriedFrom: null };
    res.json(body);
  });

  router.delete('/day-items/:id', async (req, res) => {
    const id = Uuid.parse(req.params.id);
    const deleted = await db.delete(dayItems).where(eq(dayItems.id, id)).returning({ id: dayItems.id });
    if (deleted.length === 0) throw new HttpError(404, 'not_found');
    res.status(204).end();
  });

  return router;
}
