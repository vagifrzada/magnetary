export const WEATHER_TILES = { now: 'weather-now' } as const;

/** What the sky is doing, as one of the nine pictures the tile draws (night is told apart by `isDay`). */
export type WeatherKind = 'clear' | 'partly-cloudy' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'thunder';

export type WeatherDay = {
  /** The app-zone date, `YYYY-MM-DD`. */
  date: string;
  kind: WeatherKind;
  label: string;
  /** Whole degrees Celsius. */
  high: number;
  low: number;
};

export type WeatherSummary = {
  place: string;
  /** Whole degrees Celsius and whole km/h. */
  temperature: number;
  feelsLike: number;
  kind: WeatherKind;
  label: string;
  isDay: boolean;
  windKmh: number;
  /** Percent, 0 to 100. */
  humidity: number;
  high: number;
  low: number;
  /** The day's chance of rain in percent, or null when the forecast has none. */
  rainChance: number | null;
  /** Local `HH:MM`. */
  sunrise: string;
  sunset: string;
  /** Today first, then the days after it: seven in all from a fresh forecast. */
  days: WeatherDay[];
  /** More than 3 hours since the last refresh worked, so the numbers may be out of date. */
  stale: boolean;
  /** Whole minutes since the last refresh worked. */
  ageMinutes: number;
};

/** The latest forecast stored for the place, or null while none has arrived yet. */
export type WeatherTile = { weather: WeatherSummary | null };
