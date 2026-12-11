import { BillPay, Month } from '@board/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { ModuleDeps } from '../../types';
import { monthFor, payMonthBill, storedBillRow, unpayMonthBill } from './service';

const IdParam = z.uuid();

/** Mounted at /api/expenses; owns /months/... and /month-bills/.... */
export function monthsRouter(deps: ModuleDeps): Router {
  const { db, clock } = deps;
  const router = Router();

  router.get('/months/:month', async (req, res) => {
    res.json(await monthFor(db, Month.parse(req.params.month), clock.today()));
  });

  // The way to pay a preview: stores the month, then pays the bill's row in it.
  router.post('/months/:month/bills/:billId/pay', async (req, res) => {
    const month = Month.parse(req.params.month);
    const billId = IdParam.parse(req.params.billId);
    const body = BillPay.parse(req.body);
    const today = clock.today();
    const row = await storedBillRow(db, month, today, billId);
    res.status(201).json(await payMonthBill(db, row.id, body, today));
  });

  router.post('/month-bills/:id/pay', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    res.status(201).json(await payMonthBill(db, id, BillPay.parse(req.body), clock.today()));
  });

  router.delete('/month-bills/:id/pay', async (req, res) => {
    await unpayMonthBill(db, IdParam.parse(req.params.id));
    res.status(204).end();
  });

  return router;
}
