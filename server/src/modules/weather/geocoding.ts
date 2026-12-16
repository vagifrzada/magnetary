import { WeatherPlace, type PlaceOption } from '@magnetary/shared';
import { z } from 'zod';

const SEARCH_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FETCH_TIMEOUT_MS = 10_000;
const MAX_RESULTS = 8;

/** A reply with no match has no `results` key at all. An item is checked one by one, so a bad one is only skipped. */
const replySchema = z.object({ results: z.array(z.unknown()).optional() });

const itemSchema = z.object({
  name: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  timezone: z.string(),
  admin1: z.string().optional(),
  country: z.string().optional(),
});

/** "Baku, Baku City, Azerbaijan": the name, region and country, leaving out a part that repeats an earlier one. */
function labelOf(parts: (string | undefined)[]): string {
  const label: string[] = [];
  for (const part of parts.map((p) => p?.trim())) {
    if (part && !label.some((used) => used.toLowerCase() === part.toLowerCase())) label.push(part);
  }
  return label.join(', ');
}

/**
 * Open-Meteo's city search. Throws when the call fails or the reply is not a search reply; an item with a bad zone or
 * coordinates is skipped.
 */
export async function searchPlaces(fetchImpl: typeof fetch, query: string): Promise<PlaceOption[]> {
  const url = new URL(SEARCH_URL);
  url.search = new URLSearchParams({
    name: query,
    count: String(MAX_RESULTS),
    language: 'en',
    format: 'json',
  }).toString();

  const response = await fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`geocoding-api.open-meteo.com answered HTTP ${response.status}`);
  const reply = replySchema.safeParse(await response.json());
  if (!reply.success) throw new Error('geocoding-api.open-meteo.com returned an unexpected reply');

  const places: PlaceOption[] = [];
  for (const raw of reply.data.results ?? []) {
    const item = itemSchema.safeParse(raw);
    if (!item.success) continue;
    const { name, latitude, longitude, timezone, admin1, country } = item.data;
    const place = WeatherPlace.safeParse({ name, latitude, longitude, timeZone: timezone });
    if (place.success) places.push({ ...place.data, label: labelOf([place.data.name, admin1, country]) });
  }
  return places;
}
