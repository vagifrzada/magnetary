import type { MeView } from '@magnetary/shared';
import { eq } from 'drizzle-orm';
import type { DbExecutor } from '../db/client';
import { users } from '../db/auth';
import type { Llm } from '../llm';
import type { ModuleEnv } from '../modules/types';
import { loadSettings, settingsView } from './settings';

/**
 * What `/api/auth/me` and `PATCH /api/account/profile` answer: the user, their settings and what the assistant can do
 * (read from the same `llm` the routes use).
 */
export async function loadMe(db: DbExecutor, env: ModuleEnv, llm: Llm | null, userId: string): Promise<MeView> {
  const [user] = await db
    .select({ id: users.id, email: users.email, name: users.name, role: users.role })
    .from(users)
    .where(eq(users.id, userId));
  return {
    user: user!,
    llm: { available: llm !== null, audio: llm?.audio ?? false },
    ...settingsView(await loadSettings(db, userId), env),
  };
}
