import type { JobSpec, ModuleDeps } from '../types';
import { weatherConfig } from './config';
import { fetchForecast } from './openMeteo';
import { weatherReports } from './schema';

async function refreshForecast(deps: ModuleDeps): Promise<void> {
  const config = weatherConfig(deps.env);
  const report = await fetchForecast(deps.fetchImpl, config);
  const fetchedAt = deps.clock.now();
  await deps.db
    .insert(weatherReports)
    .values({ placeKey: config.placeKey, report, fetchedAt })
    .onConflictDoUpdate({ target: weatherReports.placeKey, set: { report, fetchedAt } });
}

/** The forecast is refreshed every 30 minutes and once at start. A failed run leaves the last good one in place. */
export const WEATHER_JOBS: readonly JobSpec[] = [
  { name: 'forecast refresh', cron: '*/30 * * * *', run: refreshForecast, atStart: refreshForecast },
];
