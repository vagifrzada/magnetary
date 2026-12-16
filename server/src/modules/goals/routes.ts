import { GoalCreate, GoalPatch, GoalReorder, GoalsQuery } from '@magnetary/shared';
import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../../errors';
import { scopeOf } from '../scope';
import type { ModuleDeps } from '../types';
import { createGoal, listGoals, moveGoal, patchGoal, reorderGoals } from './service';

const IdParam = z.uuid();

/** Mounted at /api/goals. */
export function goalsRouter(deps: ModuleDeps): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const { kind, period, all } = GoalsQuery.parse(req.query);
    res.json(await listGoals(scopeOf(req, deps), { kind, period, includeArchived: all === '1' }));
  });

  router.post('/', async (req, res) => {
    const { view, created } = await createGoal(scopeOf(req, deps), GoalCreate.parse(req.body));
    res.status(created ? 201 : 200).json(view);
  });

  // Registered before /:id routes so that 'reorder' is never read as an id.
  router.post('/reorder', async (req, res) => {
    await reorderGoals(scopeOf(req, deps), GoalReorder.parse(req.body));
    res.status(204).end();
  });

  router.patch('/:id', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const patch = GoalPatch.parse(req.body);
    if (Object.keys(patch).length === 0) throw new HttpError(400, 'validation', 'Send at least one field.');
    res.json(await patchGoal(scopeOf(req, deps), id, patch));
  });

  router.post('/:id/move', async (req, res) => {
    const { view, created } = await moveGoal(scopeOf(req, deps), IdParam.parse(req.params.id));
    res.status(created ? 201 : 200).json(view);
  });

  return router;
}
