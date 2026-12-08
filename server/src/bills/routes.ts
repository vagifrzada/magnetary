import { Router } from 'express';
import type { AppDeps } from '../app';

/** Mounted at /api/bills. */
export function billsRouter(_deps: AppDeps): Router {
  return Router();
}
