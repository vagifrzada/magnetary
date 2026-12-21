import {
  DayItemCreate,
  DayItemPatch,
  FillBody,
  type FillResult,
  IsoDate,
  isPeriodKey,
  NoteBody,
  periodKey,
  ReorderBody,
  StatsQuery,
} from '@magnetary/shared';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../../errors';
import { mine, scopeOf } from '../scope';
import type { ModuleDeps } from '../types';
import { fillFromTemplate } from './fill';
import { dayItems, dayNotes } from './schema';
import {
  addOneOff,
  archiveDay,
  dayFor,
  deleteArchived,
  patchDayItem,
  removeDayItem,
  restoreDay,
  storedTemplateRow,
} from './service';
import { checklistStats } from './stats';
import { loadStatsInput } from './statsService';
import { templateRoutes } from './templateRoutes';

const Uuid = z.uuid();

/** Mounted at /api/checklist; owns /days/... and /day-items/..., and mounts the template routes. */
export function checklistRouter(deps: ModuleDeps): Router {
  const router = Router();
  router.use(templateRoutes(deps));

  /** Habits, day scores and tick times of one week, month or year (`?kind=week|month|year&period=<key>`). */
  router.get('/stats', async (req, res) => {
    const scope = scopeOf(req, deps);
    const { kind, period } = StatsQuery.refine(({ kind, period }) => period === undefined || isPeriodKey(kind, period), {
      message: 'Not a period of that kind.',
      path: ['period'],
    }).parse(req.query);
    const input = await loadStatsInput(scope);
    res.json(checklistStats(input, kind, period ?? periodKey(kind, input.today)));
  });

  router.get('/days/:date', async (req, res) => {
    const scope = scopeOf(req, deps);
    const date = IsoDate.parse(req.params.date);
    res.json(await dayFor(scope, date, scope.clock.today()));
  });

  router.post('/days/:date/items', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const { text, id } = DayItemCreate.parse(req.body);
    const scope = scopeOf(req, deps);
    const { view, created } = await addOneOff(scope, date, scope.clock.today(), text, id);
    res.status(created ? 201 : 200).json(view);
  });

  router.post('/days/:date/fill', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const { templateId } = FillBody.parse(req.body);
    const scope = scopeOf(req, deps);
    const today = scope.clock.today();
    const added = await fillFromTemplate(scope, date, today, templateId);
    const result: FillResult = { added, day: await dayFor(scope, date, today) };
    res.json(result);
  });

  router.post('/days/:date/reorder', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const { ids } = ReorderBody.parse(req.body);
    const scope = scopeOf(req, deps);
    await scope.db.transaction(async (tx) => {
      // The day's rows are locked first, in one order, so reorders that overlap wait for each other instead of
      // deadlocking on rows they update in different orders.
      const own = await tx
        .select({ id: dayItems.id })
        .from(dayItems)
        .where(
          and(
            mine(dayItems, scope),
            eq(dayItems.createdFor, date),
            isNull(dayItems.droppedAt),
            isNull(dayItems.archivedFor),
          ),
        )
        .orderBy(asc(dayItems.id))
        .for('update');
      const ownIds = new Set(own.map((item) => item.id));
      if (ids.length !== ownIds.size || new Set(ids).size !== ids.length || ids.some((id) => !ownIds.has(id))) {
        throw new HttpError(400, 'invalid_reorder');
      }
      for (const [position, id] of ids.entries()) {
        await tx
          .update(dayItems)
          .set({ position })
          .where(and(mine(dayItems, scope), eq(dayItems.id, id)));
      }
    });
    res.status(204).end();
  });

  router.put('/days/:date/note', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const { body, baseUpdatedAt } = NoteBody.parse(req.body);
    const scope = scopeOf(req, deps);
    const updatedAt = await scope.db.transaction(async (tx) => {
      const where = and(mine(dayNotes, scope), eq(dayNotes.date, date));
      if (baseUpdatedAt !== undefined) {
        // Locked, so two saves with the same base cannot both pass the check.
        const [stored] = await tx.select().from(dayNotes).where(where).for('update');
        const same =
          stored === undefined
            ? baseUpdatedAt === null
            : baseUpdatedAt !== null && stored.updatedAt.getTime() === new Date(baseUpdatedAt).getTime();
        if (!same) {
          throw new HttpError(409, 'note_conflict', {
            body: stored?.body ?? '',
            updatedAt: stored?.updatedAt.toISOString() ?? null,
          });
        }
      }
      if (body === '') {
        await tx.delete(dayNotes).where(where);
        return null;
      }
      const [saved] = await tx
        .insert(dayNotes)
        .values({ userId: scope.userId, date, body })
        .onConflictDoUpdate({ target: [dayNotes.userId, dayNotes.date], set: { body, updatedAt: sql`now()` } })
        .returning({ updatedAt: dayNotes.updatedAt });
      return saved!.updatedAt.toISOString();
    });
    res.json({ updatedAt });
  });

  router.patch('/day-items/:id', async (req, res) => {
    const id = Uuid.parse(req.params.id);
    const scope = scopeOf(req, deps);
    res.json(await patchDayItem(scope, id, DayItemPatch.parse(req.body), scope.clock.today()));
  });

  router.delete('/day-items/:id', async (req, res) => {
    await removeDayItem(scopeOf(req, deps), Uuid.parse(req.params.id));
    res.status(204).end();
  });

  /** How the web ticks or removes a preview: the day's row is stored first, then acted on like any other. */
  router.patch('/days/:date/template-items/:templateItemId', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const templateItemId = Uuid.parse(req.params.templateItemId);
    const patch = DayItemPatch.parse(req.body);
    const scope = scopeOf(req, deps);
    const today = scope.clock.today();
    const id = await storedTemplateRow(scope, date, today, templateItemId);
    res.json(await patchDayItem(scope, id, { ...patch, on: patch.on ?? date }, today));
  });

  router.delete('/days/:date/template-items/:templateItemId', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const templateItemId = Uuid.parse(req.params.templateItemId);
    const scope = scopeOf(req, deps);
    await removeDayItem(scope, await storedTemplateRow(scope, date, scope.clock.today(), templateItemId));
    res.status(204).end();
  });

  /** Archive checklist: the day's to-dos go into its Archived fold. Answers the day. */
  router.post('/days/:date/archive', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const scope = scopeOf(req, deps);
    const today = scope.clock.today();
    await archiveDay(scope, date, today);
    res.json(await dayFor(scope, date, today));
  });

  /** Brings the day's archived to-dos back. Answers the day. */
  router.post('/days/:date/restore', async (req, res) => {
    const date = IsoDate.parse(req.params.date);
    const scope = scopeOf(req, deps);
    await restoreDay(scope, date);
    res.json(await dayFor(scope, date, scope.clock.today()));
  });

  /** Deletes the day's archived to-dos for good. */
  router.delete('/days/:date/archived', async (req, res) => {
    await deleteArchived(scopeOf(req, deps), IsoDate.parse(req.params.date));
    res.status(204).end();
  });

  return router;
}
