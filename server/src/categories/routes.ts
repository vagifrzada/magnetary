import { Router } from 'express';
import type { AppDeps } from '../app';

/** Mounted at /api/categories. */
export function categoriesRouter(_deps: AppDeps): Router {
  return Router();
}
