import { BillPay, Month, NoteBody, OneOffBillCreate } from '@magnetary/shared';
import { Router } from 'express';
import { z } from 'zod';
import { scopeOf } from '../../scope';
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
  const router = Router();

  router.get('/months/:month', async (req, res) => {
    const scope = scopeOf(req, deps);
    res.json(await monthFor(scope, Month.parse(req.params.month), scope.clock.today()));
  });

  router.post('/months/:month/bills', async (req, res) => {
    const scope = scopeOf(req, deps);
    const month = Month.parse(req.params.month);
    const { view, created } = await addOneOffBill(scope, month, scope.clock.today(), OneOffBillCreate.parse(req.body));
    res.status(created ? 201 : 200).json(view);
  });

  // The way to remove a preview: stores the month, then drops the bill's row from it.
  router.delete('/months/:month/bills/:billId', async (req, res) => {
    const scope = scopeOf(req, deps);
    const month = Month.parse(req.params.month);
    const billId = IdParam.parse(req.params.billId);
    const row = await storedBillRow(scope, month, scope.clock.today(), billId);
    await removeMonthBill(scope, row.id);
    res.status(204).end();
  });

  router.put('/months/:month/note', async (req, res) => {
    const scope = scopeOf(req, deps);
    const month = Month.parse(req.params.month);
    const { body, baseUpdatedAt } = NoteBody.parse(req.body);
    res.json(await saveMonthNote(scope, month, body, baseUpdatedAt));
  });

  router.delete('/month-bills/:id', async (req, res) => {
    await removeMonthBill(scopeOf(req, deps), IdParam.parse(req.params.id));
    res.status(204).end();
  });

  // The way to pay a preview: stores the month, then pays the bill's row in it.
  router.post('/months/:month/bills/:billId/pay', async (req, res) => {
    const scope = scopeOf(req, deps);
    const month = Month.parse(req.params.month);
    const billId = IdParam.parse(req.params.billId);
    const body = BillPay.parse(req.body);
    const today = scope.clock.today();
    const row = await storedBillRow(scope, month, today, billId);
    res.status(201).json(await payMonthBill(scope, row.id, body, today));
  });

  router.post('/month-bills/:id/pay', async (req, res) => {
    const scope = scopeOf(req, deps);
    const id = IdParam.parse(req.params.id);
    res.status(201).json(await payMonthBill(scope, id, BillPay.parse(req.body), scope.clock.today()));
  });

  router.delete('/month-bills/:id/pay', async (req, res) => {
    await unpayMonthBill(scopeOf(req, deps), IdParam.parse(req.params.id));
    res.status(204).end();
  });

  return router;
}
