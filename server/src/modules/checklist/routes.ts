import {
  DayItemCreate,
  DayItemPatch,
  FillBody,
  type FillResult,
  IsoDate,
  NoteBody,
  ReorderBody,
} from '@magnetary/shared';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../../errors';
import type { ModuleDeps } from '../types';
import { fillFromTemplate } from './fill';
import { dayItems, dayNotes } from './schema';
import { addOneOff, clearDay, dayFor, patchDayItem, removeDayItem, storedTemplateRow } from './service';
import { templateRoutes } from './templateRoutes';

const Uuid = z.uuid();

/** Mounted at /api/checklist; owns /days/... and /day-items/..., and mounts the template routes. */
export function checklistRouter(deps: ModuleDeps): Router {
  const { db, clock } = deps;
  const router = Router();
  router.use(templateRoutes(deps));

  router.get('/days/:date', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    res.json(await dayFor(db, date, clock.today()));
  });

  router.post('/days/:date/items', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const { text } = DayItemCreate.parse(req.body);
    res.status(201).json(await addOneOff(db, date, clock.today(), text));
  });

  router.post('/days/:date/fill', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const { templateId } = FillBody.parse(req.body);
    const today = clock.today();
    const added = await fillFromTemplate(db, date, today, templateId);
    const result: FillResult = { added, day: await dayFor(db, date, today) };
    res.json(result);
  });

  router.post('/days/:date/reorder', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const { ids } = ReorderBody.parse(req.body);
    await db.transaction(async (tx) => {
      // The day's rows are locked first, in one order, so reorders that overlap wait for each other instead of
      // deadlocking on rows they update in different orders.
      const own = await tx
        .select({ id: dayItems.id })
        .from(dayItems)
        .where(and(eq(dayItems.createdFor, date), isNull(dayItems.droppedAt)))
        .orderBy(asc(dayItems.id))
        .for('update');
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

  router.patch('/day-items/:id', async (req, res) => {
    const id = Uuid.parse(req.params.id);
    res.json(await patchDayItem(db, id, DayItemPatch.parse(req.body), clock.today()));
  });

  router.delete('/day-items/:id', async (req, res) => {
    await removeDayItem(db, Uuid.parse(req.params.id));
    res.status(204).end();
  });

  /** How the web ticks or removes a preview: the day's row is stored first, then acted on like any other. */
  router.patch('/days/:date/template-items/:templateItemId', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const templateItemId = Uuid.parse(req.params.templateItemId);
    const patch = DayItemPatch.parse(req.body);
    const id = await storedTemplateRow(db, date, clock.today(), templateItemId);
    res.json(await patchDayItem(db, id, { ...patch, on: patch.on ?? date }, clock.today()));
  });

  router.delete('/days/:date/template-items/:templateItemId', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const templateItemId = Uuid.parse(req.params.templateItemId);
    await removeDayItem(db, await storedTemplateRow(db, date, clock.today(), templateItemId));
    res.status(204).end();
  });

  /** Deletes every to-do of the day from that day: as the trash on each row does, all at once. */
  router.delete('/days/:date/items', async (req, res) => {
    await clearDay(db, IsoDate.parse(req.params.date), clock.today());
    res.status(204).end();
  });

  return router;
}
