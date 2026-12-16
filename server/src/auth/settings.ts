import { readSettings, type SettingsPatch, type SettingsView, type UserSettings } from '@magnetary/shared';
import { eq, sql } from 'drizzle-orm';
import type { DbExecutor } from '../db/client';
import { userSettings } from '../db/auth';
import type { ModuleEnv } from '../modules/types';

/** The user's stored settings with every missing or no longer valid key at its default. */
export async function loadSettings(db: DbExecutor, userId: string): Promise<UserSettings> {
  const [row] = await db.select({ data: userSettings.data }).from(userSettings).where(eq(userSettings.userId, userId));
  return readSettings(row?.data);
}

/** Replaces the patch's top-level keys, keeps the rest, and answers the settings as they read now. */
export async function saveSettings(db: DbExecutor, userId: string, patch: SettingsPatch): Promise<UserSettings> {
  const [row] = await db
    .insert(userSettings)
    .values({ userId, data: patch })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: { data: sql`${userSettings.data} || ${JSON.stringify(patch)}::jsonb`, updatedAt: sql`now()` },
    })
    .returning({ data: userSettings.data });
  return readSettings(row!.data);
}

/** The zone in effect for settings: the user's, else `APP_TZ`, else Baku. */
export function effectiveTimeZone(settings: UserSettings, env: ModuleEnv): string {
  return settings.timeZone ?? (env.APP_TZ || 'Asia/Baku');
}

export function settingsView(settings: UserSettings, env: ModuleEnv): SettingsView {
  return {
    settings,
    timeZone: effectiveTimeZone(settings, env),
    defaults: { timeZone: env.APP_TZ || 'Asia/Baku', weatherPlace: env.WEATHER_PLACE || 'Baku' },
  };
}
