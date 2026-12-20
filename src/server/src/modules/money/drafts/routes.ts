import { DraftRequest } from '@magnetary/shared';
import { Router } from 'express';
import { scopedLlm } from '../../llm/public';
import { scopeOf } from '../../scope';
import type { ModuleDeps } from '../../types';
import { draftTransaction } from './service';

/** Mounted at /api/money/drafts: a sentence in, a draft for Add expense or Add income out. */
export function draftsRouter(deps: ModuleDeps): Router {
  const router = Router();

  router.post('/', async (req, res) => {
    const body = DraftRequest.parse(req.body);
    const scope = scopeOf(req, deps);
    const llm = await scopedLlm(deps, scope);
    res.json(await draftTransaction(scope, llm, body));
  });

  return router;
}
