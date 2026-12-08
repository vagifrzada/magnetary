import { BoardQuery } from '@board/shared';
import { Router } from 'express';
import type { AppDeps } from '../app';
import { boardFor } from './service';

/** Mounted at /api/board. */
export function boardRouter(deps: AppDeps): Router {
  const { db, clock } = deps;
  const router = Router();

  router.get('/', async (req, res) => {
    const { currency } = BoardQuery.parse(req.query);
    res.json(await boardFor(db, clock.today(), currency));
  });

  return router;
}
