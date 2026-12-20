import { z } from 'zod';
import { DISPLAY_CURRENCIES, type DisplayCurrency } from './money';
import { TILE_IDS, type TileId } from './modules';

/** True for a zone name `Intl` knows (`Asia/Baku`, `Europe/Berlin`, `UTC`). */
export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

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

/** The person's assistant settings. */
export const LlmSettings = z.strictObject({ enabled: z.boolean() });
export type LlmSettings = z.infer<typeof LlmSettings>;

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const;

/** The languages of the interface: English and Azerbaijani. User data (category names, notes, quotes) is never translated. */
export const LOCALES = ['en', 'az'] as const;
export type Locale = (typeof LOCALES)[number];
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

/** One person's settings, kept in `user_settings.data`. A new key needs a default here, never a migration. */
export type UserSettings = {
  currency: DisplayCurrency;
  theme: ThemePreference;
  /** The interface language; a new member starts in English (the owner's choice). */
  locale: Locale;
  /** Null: the app's zone (`APP_TZ`). */
  timeZone: string | null;
  /** Null: the app's place (`WEATHER_*`, Baku by default). */
  weather: WeatherPlace | null;
  /** True: `weather` follows where the user's internet connection is (`POST /api/account/locate`); false: they chose it. */
  weatherAuto: boolean;
  home: HomeLayout;
  /** The assistant (LLM) switch; off until the person turns it on, and nothing is sent to a model while it is off. */
  llm: LlmSettings;
};

export const DEFAULT_SETTINGS: UserSettings = {
  currency: 'USD',
  theme: 'system',
  locale: 'en',
  timeZone: null,
  weather: null,
  weatherAuto: true,
  home: { hidden: [], order: [] },
  llm: { enabled: false },
};

const FIELDS = {
  currency: z.enum(DISPLAY_CURRENCIES),
  theme: z.enum(THEME_PREFERENCES),
  locale: z.enum(LOCALES),
  timeZone: TimeZone.nullable(),
  weather: WeatherPlace.nullable(),
  weatherAuto: z.boolean(),
  home: HomeLayout,
  llm: LlmSettings,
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
  };
}

/**
 * `POST /api/account/locate`, sent by the web app on every load: the device's own time zone, which becomes the user's.
 * The server also finds the city of the request's IP address and makes it the weather place while `weatherAuto` is on.
 * It answers the `SettingsView` after both.
 */
export const LocateBody = z.strictObject({ timeZone: TimeZone });
export type LocateBody = z.infer<typeof LocateBody>;

/**
 * What `/api/auth/me` and `/api/account/settings` answer besides the user: the stored settings, the zone in effect
 * (the user's, else the app's) and the app's defaults, so a page can say what "default" means.
 */
export type SettingsView = {
  settings: UserSettings;
  timeZone: string;
  defaults: { timeZone: string; weatherPlace: string };
};
