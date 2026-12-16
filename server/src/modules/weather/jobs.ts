import { readSettings } from '@magnetary/shared';
import { isNull, eq } from 'drizzle-orm';
import { userSettings, users } from '../../db/auth';
import type { JobSpec, ModuleDeps } from '../types';
import { placeConfig, weatherConfig, type WeatherConfig } from './config';
import { fetchForecast } from './openMeteo';
import { weatherReports } from './schema';

/** Fetches the place's forecast and files it under the place's key, replacing the one before. */
export async function refreshPlace(
  { db, clock, fetchImpl }: Pick<ModuleDeps, 'db' | 'clock' | 'fetchImpl'>,
  config: WeatherConfig,
): Promise<void> {
  const report = await fetchForecast(fetchImpl, config);
  const fetchedAt = clock.now();
  await db
    .insert(weatherReports)
    .values({ placeKey: config.placeKey, report, fetchedAt })
    .onConflictDoUpdate({ target: weatherReports.placeKey, set: { report, fetchedAt } });
}

/** The app's place, then each place an active user picked, each once. */
async function distinctPlaces(deps: ModuleDeps): Promise<WeatherConfig[]> {
  const places = new Map<string, WeatherConfig>();
  const fallback = weatherConfig(deps.env);
  places.set(fallback.placeKey, fallback);
  const rows = await deps.db
    .select({ data: userSettings.data })
    .from(userSettings)
    .innerJoin(users, eq(users.id, userSettings.userId))
    .where(isNull(users.disabledAt));
  for (const { data } of rows) {
    const { weather } = readSettings(data);
    if (!weather) continue;
    const config = placeConfig(weather);
    if (!places.has(config.placeKey)) places.set(config.placeKey, config);
  }
  return [...places.values()];
}

/** Refreshes every distinct place. One place's failure is logged and the others go on. */
async function refreshForecasts(deps: ModuleDeps): Promise<void> {
  for (const config of await distinctPlaces(deps)) {
    try {
      await refreshPlace(deps, config);
    } catch (error) {
      console.error(`[jobs] weather/forecast refresh failed for ${config.placeKey}:`, error);
    }
  }
}

/**
 * The forecasts are refreshed every 30 minutes and once at start. A failed place keeps its last good forecast.
 */
export const WEATHER_JOBS: readonly JobSpec[] = [
  { name: 'forecast refresh', cron: '*/30 * * * *', run: refreshForecasts, atStart: refreshForecasts },
];
