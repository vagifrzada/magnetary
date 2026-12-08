import { Router } from 'express';
import type { AppDeps } from '../app';

/** Mounted at /api/board. */
export function boardRouter(_deps: AppDeps): Router {
  return Router();
}
