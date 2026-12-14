import type { WeatherKind } from './tiles';

type Condition = { kind: WeatherKind; label: string };

/** WMO weather interpretation codes, as Open-Meteo sends them. */
const CONDITIONS: Record<number, Condition> = {
  0: { kind: 'clear', label: 'Clear sky' },
  1: { kind: 'clear', label: 'Mostly clear' },
  2: { kind: 'partly-cloudy', label: 'Partly cloudy' },
  3: { kind: 'cloudy', label: 'Overcast' },
  45: { kind: 'fog', label: 'Fog' },
  48: { kind: 'fog', label: 'Freezing fog' },
  51: { kind: 'drizzle', label: 'Light drizzle' },
  53: { kind: 'drizzle', label: 'Drizzle' },
  55: { kind: 'drizzle', label: 'Heavy drizzle' },
  56: { kind: 'drizzle', label: 'Freezing drizzle' },
  57: { kind: 'drizzle', label: 'Freezing drizzle' },
  61: { kind: 'rain', label: 'Light rain' },
  63: { kind: 'rain', label: 'Rain' },
  65: { kind: 'rain', label: 'Heavy rain' },
  66: { kind: 'rain', label: 'Freezing rain' },
  67: { kind: 'rain', label: 'Freezing rain' },
  71: { kind: 'snow', label: 'Light snow' },
  73: { kind: 'snow', label: 'Snow' },
  75: { kind: 'snow', label: 'Heavy snow' },
  77: { kind: 'snow', label: 'Snow grains' },
  80: { kind: 'rain', label: 'Light showers' },
  81: { kind: 'rain', label: 'Showers' },
  82: { kind: 'rain', label: 'Heavy showers' },
  85: { kind: 'snow', label: 'Snow showers' },
  86: { kind: 'snow', label: 'Heavy snow showers' },
  95: { kind: 'thunder', label: 'Thunderstorm' },
  96: { kind: 'thunder', label: 'Thunderstorm with hail' },
  99: { kind: 'thunder', label: 'Thunderstorm with hail' },
};

/** The picture and words for a WMO weather code; a code this table lacks reads as plain cloud. */
export function conditionOf(code: number): Condition {
  return CONDITIONS[code] ?? { kind: 'cloudy', label: 'Cloudy' };
}
