import { HomeQuery, type HomeView, type TileResult } from '@magnetary/shared';
import { Router } from 'express';
import { effectiveTimeZone, loadSettings } from '../../auth/settings';
import { HttpError } from '../../errors';
import { scopeOf } from '../scope';
import type { ModuleDeps, TileContext } from '../types';

/** How long a tile may take before it answers `timeout` and the others go on without it. */
export const TILE_TIMEOUT_MS = 5000;

const TIMED_OUT = Symbol('timed out');

/** The provider's answer, or `TIMED_OUT` when it takes longer than the limit. The timer never outlives the answer. */
async function withinLimit<T>(work: Promise<T>): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), TILE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Asks every registered tile provider the user has not hidden for its data, all at once. A provider that fails costs only its own tile: a
 * coded error (such as rates_missing) is the tile's answer, one that takes over 5 seconds reads as `timeout`, and
 * anything else is logged and reads as `failed`.
 */
export async function loadTiles(deps: ModuleDeps, ctx: TileContext): Promise<Record<string, TileResult>> {
  const hidden = new Set<string>(ctx.settings.home.hidden);
  const providers = deps.modules.flatMap((module) => module.tiles ?? []).filter((provider) => !hidden.has(provider.id));
  const results = await Promise.all(
    providers.map(async (provider): Promise<[string, TileResult]> => {
      try {
        const data = await withinLimit(provider.load(deps, ctx));
        if (data === TIMED_OUT) {
          console.error(`[home] tile ${provider.id} timed out after ${TILE_TIMEOUT_MS} ms`);
          return [provider.id, { ok: false, error: 'timeout' }];
        }
        return [provider.id, { ok: true, data }];
      } catch (error) {
        if (error instanceof HttpError) return [provider.id, { ok: false, error: error.code }];
        console.error(`[home] tile ${provider.id} failed:`, error);
        return [provider.id, { ok: false, error: 'failed' }];
      }
    }),
  );
  return Object.fromEntries(results);
}

/** Mounted at /api/home. */
export function homeRouter(deps: ModuleDeps): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const { currency } = HomeQuery.parse(req.query);
    const scope = scopeOf(req, deps);
    const today = scope.clock.today();
    const settings = await loadSettings(deps.db, scope.userId);
    const timeZone = effectiveTimeZone(settings, deps.env);
    const view: HomeView = {
      today,
      currency,
      tiles: await loadTiles(deps, { today, currency, scope, settings, timeZone }),
    };
    res.json(view);
  });

  return router;
}
