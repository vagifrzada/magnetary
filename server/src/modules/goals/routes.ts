import { GoalCreate, GoalPatch, GoalReorder, GoalsQuery } from '@magnetary/shared';
import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../../errors';
import type { ModuleDeps } from '../types';
import { createGoal, listGoals, moveGoal, patchGoal, reorderGoals } from './service';

const IdParam = z.uuid();

/** Mounted at /api/goals. */
export function goalsRouter(deps: ModuleDeps): Router {
  const { db } = deps;
  const router = Router();

  router.get('/', async (req, res) => {
    const { kind, period, all } = GoalsQuery.parse(req.query);
    res.json(await listGoals(db, { kind, period, includeArchived: all === '1' }));
  });

  router.post('/', async (req, res) => {
    const { view, created } = await createGoal(db, GoalCreate.parse(req.body));
    res.status(created ? 201 : 200).json(view);
  });

  // Registered before /:id routes so that 'reorder' is never read as an id.
  router.post('/reorder', async (req, res) => {
    await reorderGoals(db, GoalReorder.parse(req.body));
    res.status(204).end();
  });

  router.patch('/:id', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const patch = GoalPatch.parse(req.body);
    if (Object.keys(patch).length === 0) throw new HttpError(400, 'validation', 'Send at least one field.');
    res.json(await patchGoal(db, id, patch));
  });

  router.post('/:id/move', async (req, res) => {
    const { view, created } = await moveGoal(db, IdParam.parse(req.params.id));
    res.status(created ? 201 : 200).json(view);
  });

  return router;
}
