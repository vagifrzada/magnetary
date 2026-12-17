import { z } from 'zod';
import type { WeatherPlace } from '../../settings';

/** `GET /api/weather/places?q=`: a city search through Open-Meteo's geocoding. */
export const PlacesQuery = z.object({ q: z.string().trim().min(2).max(100) });

/** A search result: the place to store, and a label that tells same-named places apart ("Baku, Azerbaijan"). */
export type PlaceOption = WeatherPlace & { label: string };
export type PlacesView = { places: PlaceOption[] };
