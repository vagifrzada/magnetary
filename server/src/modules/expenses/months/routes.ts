import { BillPay, Month, NoteBody, OneOffBillCreate } from '@magnetary/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { ModuleDeps } from '../../types';
import {
  addOneOffBill,
  monthFor,
  payMonthBill,
  removeMonthBill,
  saveMonthNote,
  storedBillRow,
  unpayMonthBill,
} from './service';

const IdParam = z.uuid();

/** Mounted at /api/expenses; owns /months/... and /month-bills/.... */
export function monthsRouter(deps: ModuleDeps): Router {
  const { db, clock } = deps;
  const router = Router();

  router.get('/months/:month', async (req, res) => {
    res.json(await monthFor(db, Month.parse(req.params.month), clock.today()));
  });

  router.post('/months/:month/bills', async (req, res) => {
    const month = Month.parse(req.params.month);
    const { view, created } = await addOneOffBill(db, month, clock.today(), OneOffBillCreate.parse(req.body));
    res.status(created ? 201 : 200).json(view);
  });

  // The way to remove a preview: stores the month, then drops the bill's row from it.
  router.delete('/months/:month/bills/:billId', async (req, res) => {
    const month = Month.parse(req.params.month);
    const billId = IdParam.parse(req.params.billId);
    const row = await storedBillRow(db, month, clock.today(), billId);
    await removeMonthBill(db, row.id);
    res.status(204).end();
  });

  router.put('/months/:month/note', async (req, res) => {
    const month = Month.parse(req.params.month);
    await saveMonthNote(db, month, NoteBody.parse(req.body).body);
    res.status(204).end();
  });

  router.delete('/month-bills/:id', async (req, res) => {
    await removeMonthBill(db, IdParam.parse(req.params.id));
    res.status(204).end();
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
