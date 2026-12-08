import { Router } from 'express';
import type { AppDeps } from '../app';

/** Mounted at /api; owns /spending and /networth. */
export function reportsRouter(_deps: AppDeps): Router {
  return Router();
}
