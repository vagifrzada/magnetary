import {
  CryptoMoveCreate,
  TransactionCreate,
  TransactionPatch,
  TransactionsQuery,
  TransferCreate,
} from '@magnetary/shared';
import { Router } from 'express';
import { z } from 'zod';
import { scopeOf } from '../../scope';
import type { ModuleDeps } from '../../types';
import {
  createCryptoMove,
  createExpenseOrIncome,
  createTransfer,
  deleteTransaction,
  listTransactions,
  patchTransaction,
} from './service';

const IdParam = z.uuid();

/** Mounted at /api/money; owns /transactions, /transfers and /crypto-moves. */
export function transactionsRouter(deps: ModuleDeps): Router {
  const router = Router();

  router.get('/transactions', async (req, res) => {
    res.json(await listTransactions(scopeOf(req, deps), TransactionsQuery.parse(req.query)));
  });

  router.post('/transactions', async (req, res) => {
    const { view, created } = await createExpenseOrIncome(scopeOf(req, deps), TransactionCreate.parse(req.body));
    res.status(created ? 201 : 200).json(view);
  });

  router.post('/transfers', async (req, res) => {
    const { view, created } = await createTransfer(scopeOf(req, deps), TransferCreate.parse(req.body));
    res.status(created ? 201 : 200).json(view);
  });

  router.post('/crypto-moves', async (req, res) => {
    const { view, created } = await createCryptoMove(scopeOf(req, deps), CryptoMoveCreate.parse(req.body));
    res.status(created ? 201 : 200).json(view);
  });

  router.patch('/transactions/:id', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    res.json(await patchTransaction(scopeOf(req, deps), id, TransactionPatch.parse(req.body)));
  });

  router.delete('/transactions/:id', async (req, res) => {
    await deleteTransaction(scopeOf(req, deps), IdParam.parse(req.params.id));
    res.status(204).end();
  });

  return router;
}
