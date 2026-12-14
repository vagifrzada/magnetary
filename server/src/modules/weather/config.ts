import type { ModuleEnv } from '../types';

export type WeatherConfig = {
  latitude: number;
  longitude: number;
  /** The name the tile shows. */
  place: string;
  /** Open-Meteo's `timezone`: the app's zone, so its days are the app's days. */
  timeZone: string;
  /** What a stored forecast is filed under, so a changed place never shows another place's weather. */
  placeKey: string;
};

function coordinate(env: ModuleEnv, name: string, fallback: number, limit: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || Math.abs(value) > limit)
    throw new Error(`${name} must be a number from -${limit} to ${limit}.`);
  return value;
}

/** The place the weather is for (Baku unless `WEATHER_*` say otherwise) and the app's time zone. Throws on a bad number. */
export function weatherConfig(env: ModuleEnv): WeatherConfig {
  const latitude = coordinate(env, 'WEATHER_LATITUDE', 40.4093, 90);
  const longitude = coordinate(env, 'WEATHER_LONGITUDE', 49.8671, 180);
  return {
    latitude,
    longitude,
    place: env.WEATHER_PLACE?.trim() || 'Baku',
    timeZone: env.APP_TZ || 'Asia/Baku',
    placeKey: `${latitude},${longitude}`,
  };
}
