import { Router } from 'express';
import type { AppDeps } from '../app';

/** Mounted at /api; owns /days/... and /day-items/... */
export function daysRouter(_deps: AppDeps): Router {
  return Router();
}
