import { BillCreate, BillMonthPay, BillPatch, BillsQuery, ChecklistQuery } from '@board/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { ModuleDeps } from '../../types';
import { checklistFor, payMonthBill, storedBillRow, toChecklistItem, unpayMonthBill } from '../months/service';
import { createBill, getBill, listBills, patchBill } from './service';

const IdParam = z.uuid();

/** Mounted at /api/expenses/bills. */
export function billsRouter(deps: ModuleDeps): Router {
  const { db, clock } = deps;
  const router = Router();

  router.get('/', async (req, res) => {
    const { all } = BillsQuery.parse(req.query);
    res.json(await listBills(db, all === '1'));
  });

  // Deprecated, with POST and DELETE /:id/pay: thin wrappers over the month rows, kept until Home reads the months.
  // Registered before the /:id routes so 'checklist' is never read as an id.
  router.get('/checklist', async (req, res) => {
    const { month } = ChecklistQuery.parse(req.query);
    res.json(await checklistFor(db, month, clock.today()));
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
    const { month, ...body } = BillMonthPay.parse(req.body);
    const today = clock.today();
    const row = await storedBillRow(db, month, today, id);
    const paid = await payMonthBill(db, row.id, body, today);
    res.status(201).json(toChecklistItem({ ...paid, billId: id }));
  });

  router.delete('/:id/pay', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const { month } = ChecklistQuery.parse(req.query);
    await unpayMonthBill(db, (await storedBillRow(db, month, clock.today(), id)).id);
    res.status(204).end();
  });

  return router;
}
