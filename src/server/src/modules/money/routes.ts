import { NetworthQuery } from '@magnetary/shared';
import { Router } from 'express';
import { scopeOf } from '../scope';
import type { ModuleDeps } from '../types';
import { accountsRouter } from './accounts/routes';
import { categoriesRouter } from './categories/routes';
import { draftsRouter } from './drafts/routes';
import { tagsRouter } from './tags/routes';
import { networthHistory } from './networth/history';
import { transactionsRouter } from './transactions/routes';

/** Mounted at /api/money; owns /accounts, /categories, /tags, /drafts, /transactions, /transfers, /crypto-moves and /networth. */
export function moneyRouter(deps: ModuleDeps): Router {
  const router = Router();

  router.use('/accounts', accountsRouter(deps));
  router.use('/categories', categoriesRouter(deps));
  router.use('/tags', tagsRouter(deps));
  router.use('/drafts', draftsRouter(deps));
  router.use(transactionsRouter(deps));

  router.get('/networth', async (req, res) => {
    const { currency, days } = NetworthQuery.parse(req.query);
    const scope = scopeOf(req, deps);
    res.json(await networthHistory(scope, scope.clock.today(), currency, days));
  });

  return router;
}
