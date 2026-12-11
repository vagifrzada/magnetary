import { BillCreate, BillPatch, BillPay, BillsQuery, ChecklistQuery } from '@board/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { ModuleDeps } from '../../types';
import { checklistFor, createBill, getBill, listBills, patchBill, payBill, unpayBill } from './service';

const IdParam = z.uuid();

/** Mounted at /api/expenses/bills. */
export function billsRouter(deps: ModuleDeps): Router {
  const { db, clock } = deps;
  const router = Router();

  router.get('/', async (req, res) => {
    const { all } = BillsQuery.parse(req.query);
    res.json(await listBills(db, all === '1'));
  });

  // Registered before the /:id routes so 'checklist' is never read as an id.
  router.get('/checklist', async (req, res) => {
    const { month } = ChecklistQuery.parse(req.query);
    res.json(await checklistFor(db, month));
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

  router.post('/:id/pay', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    res.status(201).json(await payBill(db, id, BillPay.parse(req.body), clock.today()));
  });

  router.delete('/:id/pay', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const { month } = ChecklistQuery.parse(req.query);
    await unpayBill(db, id, month);
    res.status(204).end();
  });

  return router;
}
