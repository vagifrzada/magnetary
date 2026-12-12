import { AnalyticsQuery, SpendingQuery } from '@board/shared';
import { Router } from 'express';
import type { ModuleDeps } from '../types';
import { analyticsFor } from './analytics/service';
import { billsRouter } from './bills/routes';
import { monthsRouter } from './months/routes';
import { spendingFor } from './spending';

/** Mounted at /api/expenses; owns /bills/..., /months/..., /month-bills/..., /spending and /analytics. */
export function expensesRouter(deps: ModuleDeps): Router {
  const { db, clock } = deps;
  const router = Router();

  router.use('/bills', billsRouter(deps));
  router.use(monthsRouter(deps));

  router.get('/spending', async (req, res) => {
    const { currency, months } = SpendingQuery.parse(req.query);
    res.json(await spendingFor(db, clock.today(), currency, months));
  });

  router.get('/analytics', async (req, res) => {
    const { month, currency } = AnalyticsQuery.parse(req.query);
    res.json(await analyticsFor(db, month, clock.today(), currency));
  });

  return router;
}
