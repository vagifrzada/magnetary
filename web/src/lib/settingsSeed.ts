import { DEFAULT_SETTINGS, DISPLAY_CURRENCIES, type SettingsPatch, type UserSettings } from '@magnetary/shared';
import { CURRENCY_STORAGE_KEY } from './currency';
import { readStorage, writeStorage } from './storage';
import { storedTheme } from './theme';

const seededKey = (userId: string) => `magnetary.settingsSeeded.${userId}`;

/**
 * Once for each browser and user, the currency and theme this browser had before they were saved on the server move up
 * to it, but only while the server still has the default, so a choice made on another device is never overwritten.
 * Null when there is nothing to send (or it has been done).
 */
export function seedFromBrowser(userId: string, server: UserSettings): SettingsPatch | null {
  if (readStorage(seededKey(userId)) !== null) return null;
  const patch: SettingsPatch = {};
  const currency = DISPLAY_CURRENCIES.find((option) => option === readStorage(CURRENCY_STORAGE_KEY));
  if (currency && currency !== DEFAULT_SETTINGS.currency && server.currency === DEFAULT_SETTINGS.currency) {
    patch.currency = currency;
  }
  const theme = storedTheme();
  if (theme !== DEFAULT_SETTINGS.theme && server.theme === DEFAULT_SETTINGS.theme) patch.theme = theme;
  return Object.keys(patch).length > 0 ? patch : null;
}

/** The seeding is done for this browser and user. */
export function markSeeded(userId: string): void {
  writeStorage(seededKey(userId), '1');
}
