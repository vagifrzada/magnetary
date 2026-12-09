import { NetworthQuery, SpendingQuery } from '@board/shared';
import { Router } from 'express';
import type { AppDeps } from '../app';
import { networthHistory } from './networth';
import { spendingFor } from './spending';

/** Mounted at /api; owns /spending and /networth. */
export function reportsRouter(deps: AppDeps): Router {
  const { db, clock } = deps;
  const router = Router();

  router.get('/spending', async (req, res) => {
    const { currency, months } = SpendingQuery.parse(req.query);
    res.json(await spendingFor(db, clock.today(), currency, months));
  });

  router.get('/networth', async (req, res) => {
    const { currency, days } = NetworthQuery.parse(req.query);
    res.json(await networthHistory(db, clock.today(), currency, days));
  });

  return router;
}
