import { BillCreate, BillPatch, BillsQuery } from '@magnetary/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { ModuleDeps } from '../../types';
import { createBill, getBill, listBills, patchBill } from './service';

const IdParam = z.uuid();

/** Mounted at /api/expenses/bills. */
export function billsRouter(deps: ModuleDeps): Router {
  const { db, clock } = deps;
  const router = Router();

  router.get('/', async (req, res) => {
    const { all, currency } = BillsQuery.parse(req.query);
    res.json(await listBills(db, all === '1', currency && { currency, today: clock.today() }));
  });

  router.get('/:id', async (req, res) => {
    res.json(await getBill(db, IdParam.parse(req.params.id)));
  });

  router.post('/', async (req, res) => {
    const { view, created } = await createBill(db, clock.today(), BillCreate.parse(req.body));
    res.status(created ? 201 : 200).json(view);
  });

  router.patch('/:id', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    res.json(await patchBill(db, clock.today(), id, BillPatch.parse(req.body)));
  });

  return router;
}
