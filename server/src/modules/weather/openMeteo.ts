import { z } from 'zod';
import type { WeatherConfig } from './config';

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const FETCH_TIMEOUT_MS = 10_000;
/** Today and the three days after it. */
const FORECAST_DAYS = 4;

export type WeatherDayReport = {
  /** The app-zone date, `YYYY-MM-DD`. */
  date: string;
  /** A WMO weather code. */
  code: number;
  high: number;
  low: number;
  /** Percent, or null when Open-Meteo has no figure. */
  rainChance: number | null;
  /** Local `HH:MM`. */
  sunrise: string;
  sunset: string;
};

/** What the tile needs of a forecast, in °C and km/h, as it is stored. */
export type WeatherReport = {
  current: {
    temperature: number;
    feelsLike: number;
    code: number;
    isDay: boolean;
    windKmh: number;
    humidity: number;
  };
  /** Today first, then the days after it. */
  days: WeatherDayReport[];
};

const temperature = z.number().min(-100).max(80);
const dayList = <T extends z.ZodType>(item: T) => z.array(item).length(FORECAST_DAYS);
const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

/** Only the fields the tile reads; the reply's other fields are ignored. */
const replySchema = z.object({
  current: z.object({
    temperature_2m: temperature,
    apparent_temperature: temperature,
    weather_code: z.number().int(),
    wind_speed_10m: z.number().min(0).max(500),
    relative_humidity_2m: z.number().min(0).max(100),
    is_day: z.union([z.literal(0), z.literal(1)]),
  }),
  daily: z.object({
    time: dayList(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
    weather_code: dayList(z.number().int()),
    temperature_2m_max: dayList(temperature),
    temperature_2m_min: dayList(temperature),
    precipitation_probability_max: dayList(z.number().min(0).max(100).nullable()),
    sunrise: dayList(localTime),
    sunset: dayList(localTime),
  }),
});

/** Open-Meteo's forecast for the place. Throws when the call fails or the reply is not the shape the tile needs. */
export async function fetchForecast(fetchImpl: typeof fetch, config: WeatherConfig): Promise<WeatherReport> {
  const url = new URL(FORECAST_URL);
  url.search = new URLSearchParams({
    latitude: String(config.latitude),
    longitude: String(config.longitude),
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
    temperature_unit: 'celsius',
    wind_speed_unit: 'kmh',
    timezone: config.timeZone,
    forecast_days: String(FORECAST_DAYS),
  }).toString();

  const response = await fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`open-meteo.com answered HTTP ${response.status}`);
  const parsed = replySchema.safeParse(await response.json());
  if (!parsed.success) throw new Error('open-meteo.com returned an unexpected reply');

  const { current, daily } = parsed.data;
  return {
    current: {
      temperature: current.temperature_2m,
      feelsLike: current.apparent_temperature,
      code: current.weather_code,
      isDay: current.is_day === 1,
      windKmh: current.wind_speed_10m,
      humidity: current.relative_humidity_2m,
    },
    days: daily.time.map((date, i) => ({
      date,
      code: daily.weather_code[i]!,
      high: daily.temperature_2m_max[i]!,
      low: daily.temperature_2m_min[i]!,
      rainChance: daily.precipitation_probability_max[i]!,
      sunrise: daily.sunrise[i]!.slice(11),
      sunset: daily.sunset[i]!.slice(11),
    })),
  };
}
