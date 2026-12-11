import { HomeQuery, type HomeView, type TileResult } from '@board/shared';
import { Router } from 'express';
import { HttpError } from '../../errors';
import type { ModuleDeps, TileContext } from '../types';

/**
 * Asks every registered tile provider for its data, all at once. A provider that fails costs only its own tile: a
 * coded error (such as rates_missing) is the tile's answer, anything else is logged and reads as `failed`.
 */
export async function loadTiles(deps: ModuleDeps, ctx: TileContext): Promise<Record<string, TileResult>> {
  const providers = deps.modules.flatMap((module) => module.tiles ?? []);
  const results = await Promise.all(
    providers.map(async (provider): Promise<[string, TileResult]> => {
      try {
        return [provider.id, { ok: true, data: await provider.load(deps, ctx) }];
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
    const today = deps.clock.today();
    const view: HomeView = { today, currency, tiles: await loadTiles(deps, { today, currency }) };
    res.json(view);
  });

  return router;
}
