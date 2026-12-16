import { conditionOf, WEATHER_TILES, type WeatherSummary, type WeatherTile } from '@magnetary/shared';
import { eq } from 'drizzle-orm';
import type { ServerModule, TileProvider } from '../types';
import { placeConfig, weatherConfig } from './config';
import { refreshPlace, WEATHER_JOBS } from './jobs';
import { weatherRouter } from './routes';
import { weatherReports } from './schema';

/** A forecast older than this is shown as out of date. */
const STALE_AFTER_MS = 3 * 60 * 60 * 1000;
const NEXT_DAYS = 3;

/** The calendar date of `moment` in `timeZone` (YYYY-MM-DD). */
function dayIn(timeZone: string, moment: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    moment,
  );
}

/**
 * The forecast for the user's place, else the app's, shaped for the tile: today in the place's own zone, then the next
 * three days. The app's place is only read (the job refreshes it). A place the user just picked has no forecast yet, so
 * the tile fetches and stores it once; a failure gives none. It is null too when the stored forecast no longer reaches
 * today.
 */
export const weatherNowTile: TileProvider<WeatherTile> = {
  id: WEATHER_TILES.now,
  async load(deps, { settings }) {
    const { db, clock, env } = deps;
    const config = settings.weather ? placeConfig(settings.weather) : weatherConfig(env);
    const readRow = async () => {
      const [found] = await db
        .select({ report: weatherReports.report, fetchedAt: weatherReports.fetchedAt })
        .from(weatherReports)
        .where(eq(weatherReports.placeKey, config.placeKey))
        .limit(1);
      return found;
    };
    let row = await readRow();
    if (!row && settings.weather) {
      try {
        await refreshPlace(deps, config);
        row = await readRow();
      } catch (error) {
        console.error(`[weather] forecast for ${config.placeKey} failed:`, error);
      }
    }
    const today = dayIn(config.timeZone, clock.now());
    const todayAt = row?.report.days.findIndex((day) => day.date === today) ?? -1;
    if (!row || todayAt < 0) return { weather: null };

    const { current, days } = row.report;
    const [first] = days.slice(todayAt);
    const ageMs = Math.max(0, clock.now().getTime() - row.fetchedAt.getTime());
    const now = conditionOf(current.code);
    const weather: WeatherSummary = {
      place: config.place,
      temperature: Math.round(current.temperature),
      feelsLike: Math.round(current.feelsLike),
      kind: now.kind,
      label: now.label,
      isDay: current.isDay,
      windKmh: Math.round(current.windKmh),
      humidity: Math.round(current.humidity),
      high: Math.round(first!.high),
      low: Math.round(first!.low),
      rainChance: first!.rainChance === null ? null : Math.round(first!.rainChance),
      sunrise: first!.sunrise,
      sunset: first!.sunset,
      days: days.slice(todayAt + 1, todayAt + 1 + NEXT_DAYS).map((day) => ({
        date: day.date,
        ...conditionOf(day.code),
        high: Math.round(day.high),
        low: Math.round(day.low),
      })),
      stale: ageMs > STALE_AFTER_MS,
      ageMinutes: Math.floor(ageMs / 60_000),
    };
    return { weather };
  },
};

export const weatherModule: ServerModule = {
  id: 'weather',
  router: weatherRouter,
  jobs: WEATHER_JOBS,
  tiles: [weatherNowTile],
};
