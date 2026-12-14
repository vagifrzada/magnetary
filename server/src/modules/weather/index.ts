import { conditionOf, WEATHER_TILES, type WeatherSummary, type WeatherTile } from '@magnetary/shared';
import { eq } from 'drizzle-orm';
import type { ServerModule, TileProvider } from '../types';
import { weatherConfig } from './config';
import { WEATHER_JOBS } from './jobs';
import { weatherReports } from './schema';

/** A forecast older than this is shown as out of date. */
const STALE_AFTER_MS = 3 * 60 * 60 * 1000;
const NEXT_DAYS = 3;

/**
 * The stored forecast for the configured place, shaped for the tile: today, then the next three days. It never calls
 * Open-Meteo (the job does), and it is null while nothing is stored, or when the stored forecast no longer reaches today.
 */
export const weatherNowTile: TileProvider<WeatherTile> = {
  id: WEATHER_TILES.now,
  async load({ db, clock, env }, { today }) {
    const config = weatherConfig(env);
    const [row] = await db
      .select({ report: weatherReports.report, fetchedAt: weatherReports.fetchedAt })
      .from(weatherReports)
      .where(eq(weatherReports.placeKey, config.placeKey))
      .limit(1);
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

export const weatherModule: ServerModule = { id: 'weather', jobs: WEATHER_JOBS, tiles: [weatherNowTile] };
