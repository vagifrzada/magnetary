import { Router } from 'express';
import type { AppDeps } from '../app';

/** Mounted at /api/accounts. */
export function accountsRouter(_deps: AppDeps): Router {
  return Router();
}
