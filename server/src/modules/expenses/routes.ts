import { AnalyticsQuery } from '@magnetary/shared';
import { Router } from 'express';
import { scopeOf } from '../scope';
import type { ModuleDeps } from '../types';
import { analyticsFor } from './analytics/service';
import { billsRouter } from './bills/routes';
import { monthsRouter } from './months/routes';

/** Mounted at /api/expenses; owns /bills/..., /months/..., /month-bills/... and /analytics. */
export function expensesRouter(deps: ModuleDeps): Router {
  const router = Router();

  router.use('/bills', billsRouter(deps));
  router.use(monthsRouter(deps));

  router.get('/analytics', async (req, res) => {
    const { month, currency } = AnalyticsQuery.parse(req.query);
    const scope = scopeOf(req, deps);
    res.json(await analyticsFor(scope, month, scope.clock.today(), currency));
  });

  return router;
}
