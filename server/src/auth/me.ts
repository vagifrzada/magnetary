import type { MeView } from '@magnetary/shared';
import { eq } from 'drizzle-orm';
import type { DbExecutor } from '../db/client';
import { users } from '../db/auth';
import type { ModuleEnv } from '../modules/types';
import { loadSettings, settingsView } from './settings';

/** What `/api/auth/me` and `PATCH /api/account/profile` answer: the user and their settings. */
export async function loadMe(db: DbExecutor, env: ModuleEnv, userId: string): Promise<MeView> {
  const [user] = await db
    .select({ id: users.id, email: users.email, name: users.name, role: users.role })
    .from(users)
    .where(eq(users.id, userId));
  return { user: user!, ...settingsView(await loadSettings(db, userId), env) };
}
