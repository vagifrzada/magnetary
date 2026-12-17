import { BillCreate, BillPatch, BillsQuery } from '@magnetary/shared';
import { Router } from 'express';
import { z } from 'zod';
import { scopeOf } from '../../scope';
import type { ModuleDeps } from '../../types';
import { createBill, getBill, listBills, patchBill } from './service';

const IdParam = z.uuid();

/** Mounted at /api/expenses/bills. */
export function billsRouter(deps: ModuleDeps): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const scope = scopeOf(req, deps);
    const { all, currency } = BillsQuery.parse(req.query);
    res.json(await listBills(scope, all === '1', currency && { currency, today: scope.clock.today() }));
  });

  router.get('/:id', async (req, res) => {
    res.json(await getBill(scopeOf(req, deps), IdParam.parse(req.params.id)));
  });

  router.post('/', async (req, res) => {
    const scope = scopeOf(req, deps);
    const { view, created } = await createBill(scope, scope.clock.today(), BillCreate.parse(req.body));
    res.status(created ? 201 : 200).json(view);
  });

  router.patch('/:id', async (req, res) => {
    const scope = scopeOf(req, deps);
    const id = IdParam.parse(req.params.id);
    res.json(await patchBill(scope, scope.clock.today(), id, BillPatch.parse(req.body)));
  });

  return router;
}
