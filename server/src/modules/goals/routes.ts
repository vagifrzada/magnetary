import { GoalCreate, GoalsQuery } from '@board/shared';
import { Router } from 'express';
import type { ModuleDeps } from '../types';
import { createGoal, listGoals } from './service';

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

  return router;
}
