import { SpendingQuery } from '@board/shared';
import { Router } from 'express';
import type { AppDeps } from '../app';
import { spendingFor } from './spending';

/** Mounted at /api; owns /spending. */
export function reportsRouter(deps: AppDeps): Router {
  const { db, clock } = deps;
  const router = Router();

  router.get('/spending', async (req, res) => {
    const { currency, months } = SpendingQuery.parse(req.query);
    res.json(await spendingFor(db, clock.today(), currency, months));
  });

  return router;
}
