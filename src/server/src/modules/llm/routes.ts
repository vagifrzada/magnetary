import type { LlmStatus } from '@magnetary/shared';
import { Router } from 'express';
import { loadSettings } from '../../auth/settings';
import { scopeOf } from '../scope';
import type { ModuleDeps } from '../types';
import { monthTokens } from './usage';

/** Mounted at /api/llm. */
export function llmRouter(deps: ModuleDeps): Router {
  const router = Router();

  router.get('/status', async (req, res) => {
    const scope = scopeOf(req, deps);
    const settings = await loadSettings(scope.db, scope.userId);
    const status: LlmStatus = {
      available: deps.llm !== null,
      enabled: settings.llm.enabled,
      audio: deps.llm?.audio ?? false,
      provider: deps.llm?.label ?? null,
      usedTokens: await monthTokens(scope),
      monthlyTokens: deps.llm?.monthlyTokens ?? 0,
    };
    res.json(status);
  });

  return router;
}
