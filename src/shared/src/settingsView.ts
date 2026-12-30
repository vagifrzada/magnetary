// The settings as the web app reads them, apart from the schemas in settings.ts: every page needs these at start, and
// importing them must not bring zod along.
import type { DisplayCurrency } from './money';
import type { HomeLayout, LlmSettings, WeatherPlace } from './settings';

/** True for a zone name `Intl` knows (`Asia/Baku`, `Europe/Berlin`, `UTC`). */
export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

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
  /** The assistant's switches; `enabled` is off until the person turns it on, and nothing is sent to a model while it is off. */
  llm: LlmSettings;
  /** Tickers added by hand in the position calculator, newest first; the ones with logged trades need no entry here. */
  tickers: string[];
};

export const DEFAULT_SETTINGS: UserSettings = {
  currency: 'USD',
  theme: 'system',
  locale: 'en',
  timeZone: null,
  weather: null,
  weatherAuto: true,
  home: { hidden: [], order: [] },
  llm: { enabled: false, expenses: true, screenshots: true, reviews: true },
  tickers: [],
};

/**
 * What `/api/auth/me` and `/api/account/settings` answer besides the user: the stored settings, the zone in effect
 * (the user's, else the app's) and the app's defaults, so a page can say what "default" means.
 */
export type SettingsView = {
  settings: UserSettings;
  timeZone: string;
  defaults: { timeZone: string; weatherPlace: string };
};
