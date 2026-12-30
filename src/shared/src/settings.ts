import { z } from 'zod';
import { DISPLAY_CURRENCIES } from './money';
import { TILE_IDS, type TileId } from './modules';
import { DEFAULT_SETTINGS, isTimeZone, LOCALES, THEME_PREFERENCES, type UserSettings } from './settingsView';

export * from './settingsView';

export const TimeZone = z.string().trim().min(1).max(64).refine(isTimeZone, 'Pick a time zone from the list.');

/** A place the weather tile shows, as Open-Meteo's geocoding found it. `timeZone` is the place's own zone. */
export const WeatherPlace = z.strictObject({
  name: z.string().trim().min(1).max(100),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  timeZone: TimeZone,
});
export type WeatherPlace = z.infer<typeof WeatherPlace>;

const TileIdSchema = z.enum(TILE_IDS as [TileId, ...TileId[]]);
const uniqueTiles = z
  .array(TileIdSchema)
  .max(TILE_IDS.length)
  .refine((ids) => new Set(ids).size === ids.length, 'A tile is listed twice.');

/** Home's layout: the tiles turned off, and the order the user put tiles in (tiles never placed follow by their own order). */
export const HomeLayout = z.strictObject({ hidden: uniqueTiles, order: uniqueTiles });
export type HomeLayout = z.infer<typeof HomeLayout>;

/** The person's assistant settings: the switch for all of it, then one for each thing it does (on unless turned off). */
export const LlmSettings = z.strictObject({
  enabled: z.boolean(),
  expenses: z.boolean().default(true),
  screenshots: z.boolean().default(true),
  reviews: z.boolean().default(true),
});
export type LlmSettings = z.infer<typeof LlmSettings>;

/** Kept as a coin's base, 'BTC' (`baseCoin`), like a trade's. */
const Tickers = z
  .array(z.string().regex(/^[A-Z0-9]{1,20}$/, 'Enter a coin, like BTC.'))
  .max(200)
  .refine((tickers) => new Set(tickers).size === tickers.length, 'A ticker is listed twice.');

const FIELDS = {
  currency: z.enum(DISPLAY_CURRENCIES),
  theme: z.enum(THEME_PREFERENCES),
  locale: z.enum(LOCALES),
  timeZone: TimeZone.nullable(),
  weather: WeatherPlace.nullable(),
  weatherAuto: z.boolean(),
  home: HomeLayout,
  llm: LlmSettings,
  tickers: Tickers,
} satisfies { [K in keyof UserSettings]: z.ZodType<UserSettings[K]> };

/** `PATCH /api/account/settings`: any top-level keys, each replaced whole; an unknown key is a 400. */
export const SettingsPatch = z
  .strictObject({
    currency: FIELDS.currency.optional(),
    theme: FIELDS.theme.optional(),
    locale: FIELDS.locale.optional(),
    timeZone: FIELDS.timeZone.optional(),
    weather: FIELDS.weather.optional(),
    weatherAuto: FIELDS.weatherAuto.optional(),
    home: FIELDS.home.optional(),
    llm: FIELDS.llm.optional(),
    tickers: FIELDS.tickers.optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Nothing to change.');
export type SettingsPatch = z.infer<typeof SettingsPatch>;

/**
 * The stored settings, read leniently: a key that is missing or no longer valid (a tile that was removed, a zone `Intl`
 * dropped) falls back to its default instead of failing the request.
 */
export function readSettings(data: unknown): UserSettings {
  const stored: Record<string, unknown> = typeof data === 'object' && data !== null ? { ...data } : {};
  const field = <K extends keyof UserSettings>(key: K): UserSettings[K] => {
    const parsed = FIELDS[key].safeParse(stored[key]);
    return parsed.success ? (parsed.data as UserSettings[K]) : DEFAULT_SETTINGS[key];
  };
  if (stored.home && typeof stored.home === 'object') {
    // Keep the tiles that still exist rather than dropping the whole layout for one removed tile.
    const home = stored.home as Record<string, unknown>;
    const known = (ids: unknown) =>
      Array.isArray(ids) ? [...new Set(ids)].filter((id): id is TileId => TILE_IDS.includes(id as TileId)) : [];
    stored.home = { hidden: known(home.hidden), order: known(home.order) };
  }
  return {
    currency: field('currency'),
    theme: field('theme'),
    locale: field('locale'),
    timeZone: field('timeZone'),
    weather: field('weather'),
    weatherAuto: field('weatherAuto'),
    home: field('home'),
    llm: field('llm'),
    tickers: field('tickers'),
  };
}

/**
 * `POST /api/account/locate`, sent by the web app on every load: the device's own time zone, which becomes the user's.
 * The server also finds the city of the request's IP address and makes it the weather place while `weatherAuto` is on.
 * It answers the `SettingsView` after both.
 */
export const LocateBody = z.strictObject({ timeZone: TimeZone });
export type LocateBody = z.infer<typeof LocateBody>;
