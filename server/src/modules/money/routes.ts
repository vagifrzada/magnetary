import { NetworthQuery } from '@magnetary/shared';
import { Router } from 'express';
import type { ModuleDeps } from '../types';
import { accountsRouter } from './accounts/routes';
import { categoriesRouter } from './categories/routes';
import { networthHistory } from './networth/history';
import { transactionsRouter } from './transactions/routes';

/** Mounted at /api/money; owns /accounts, /categories, /transactions, /transfers, /crypto-moves and /networth. */
export function moneyRouter(deps: ModuleDeps): Router {
  const { db, clock } = deps;
  const router = Router();

  router.use('/accounts', accountsRouter(deps));
  router.use('/categories', categoriesRouter(deps));
  router.use(transactionsRouter(deps));

  router.get('/networth', async (req, res) => {
    const { currency, days } = NetworthQuery.parse(req.query);
    res.json(await networthHistory(db, clock.today(), currency, days));
  });

  return router;
}
