import { Router } from 'express';
import type { AppDeps } from '../app';

/** Mounted at /api; owns /transactions, /transfers and /crypto-moves. */
export function transactionsRouter(_deps: AppDeps): Router {
  return Router();
}
