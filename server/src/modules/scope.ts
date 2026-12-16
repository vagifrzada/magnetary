import { readSettings } from '@magnetary/shared';
import { asc, eq, isNull, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Request } from 'express';
import { zonedClock, type Clock } from '../clock';
import { userSettings, users } from '../db/auth';
import type { DbExecutor } from '../db/client';
import { HttpError } from '../errors';
import type { ModuleDeps } from './types';

/**
 * Whose data a call works on. Every service that touches a personal table takes one instead of `db`, filters with
 * `mine(table, scope)` and sets `userId` on every insert. Inside a transaction pass `{ ...scope, db: tx }`.
 */
export type Scope = { db: DbExecutor; userId: string; clock: Clock };

/** The scope of the logged-in user (`requireAuth` set `req.auth`); the clock reads the user's own time zone, if any. */
export function scopeOf(req: Request, deps: Pick<ModuleDeps, 'db' | 'clock'>): Scope {
  if (!req.auth) throw new HttpError(401, 'unauthorized');
  return userScope(deps, req.auth.userId, req.auth.timeZone);
}

/** The scope of one user outside a request (jobs, seeds); `timeZone` is their own zone, null for the app's. */
export function userScope(
  deps: Pick<ModuleDeps, 'db' | 'clock'>,
  userId: string,
  timeZone: string | null = null,
): Scope {
  return { db: deps.db, userId, clock: timeZone ? zonedClock(deps.clock, timeZone) : deps.clock };
}

/** `user_id = <scope's user>` for a personal table. */
export function mine(table: { userId: AnyPgColumn }, scope: Pick<Scope, 'userId'>): SQL {
  return eq(table.userId, scope.userId);
}

/** Every user who is not turned off, oldest first. */
export async function activeUserIds(db: DbExecutor): Promise<string[]> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(isNull(users.disabledAt))
    .orderBy(asc(users.createdAt));
  return rows.map((row) => row.id);
}

/** Every active user with the time zone they chose (null: the app's), oldest first. */
async function activeUsers(db: DbExecutor): Promise<{ id: string; timeZone: string | null }[]> {
  const rows = await db
    .select({ id: users.id, settings: userSettings.data })
    .from(users)
    .leftJoin(userSettings, eq(userSettings.userId, users.id))
    .where(isNull(users.disabledAt))
    .orderBy(asc(users.createdAt));
  return rows.map((row) => ({ id: row.id, timeZone: readSettings(row.settings).timeZone }));
}

/**
 * Runs `fn` for each active user, one at a time, with a scope whose clock is in that user's own time zone. One user's
 * failure is logged and the others still run.
 */
export async function forEachUser(
  deps: Pick<ModuleDeps, 'db' | 'clock'>,
  fn: (scope: Scope) => Promise<void>,
  label: string,
): Promise<void> {
  for (const { id: userId, timeZone } of await activeUsers(deps.db)) {
    try {
      await fn(userScope(deps, userId, timeZone));
    } catch (error) {
      console.error(`[jobs] ${label} failed for user ${userId}:`, error);
    }
  }
}
