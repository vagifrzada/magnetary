import { PlacesQuery, type PlacesView } from '@magnetary/shared';
import { Router } from 'express';
import { HttpError } from '../../errors';
import type { ModuleDeps } from '../types';
import { searchPlaces } from './geocoding';

/** Mounted at /api/weather. */
export function weatherRouter(deps: ModuleDeps): Router {
  const router = Router();

  router.get('/places', async (req, res) => {
    const { q } = PlacesQuery.parse(req.query);
    let places: PlacesView['places'];
    try {
      places = await searchPlaces(deps.fetchImpl, q);
    } catch (error) {
      console.error('[weather] place search failed:', error);
      throw new HttpError(502, 'weather_unavailable');
    }
    res.json({ places } satisfies PlacesView);
  });

  return router;
}
