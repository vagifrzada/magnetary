import { createHash, randomBytes } from 'node:crypto';
import { readSettings } from '@magnetary/shared';
import { and, eq, gt, isNull, lte, ne } from 'drizzle-orm';
import type { Request, RequestHandler } from 'express';
import type { AppDeps } from '../app';
import type { Db, DbExecutor } from '../db/client';
import { sessions, userSettings, users } from '../db/schema';
import { HttpError } from '../errors';

import './context';

export const SESSION_COOKIE = 'magnetary_session';
export const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const LAST_USED_REFRESH_MS = 60 * 60 * 1000;
const USER_AGENT_MAX = 300;

/** The database keeps only the sha256 hex of a token (session cookies and one-time links). */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** 32 random bytes in base64url. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Starts a session for `userId` and returns its token for the cookie. Expired sessions are swept on the way. The
 * browser's user agent (cut to 300 characters) names the device in the signed-in list.
 */
export async function createSession(
  db: DbExecutor,
  userId: string,
  now: Date,
  userAgent?: string | null,
): Promise<string> {
  const token = newToken();
  await db.delete(sessions).where(lte(sessions.expiresAt, now));
  await db.insert(sessions).values({
    tokenHash: hashToken(token),
    userId,
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
    lastUsedAt: now,
    userAgent: userAgent?.slice(0, USER_AGENT_MAX) || null,
  });
  return token;
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

/** Ends every session of one user, except `exceptSessionId` when given. Returns how many ended. */
export async function deleteUserSessions(db: DbExecutor, userId: string, exceptSessionId?: string): Promise<number> {
  const ended = await db
    .delete(sessions)
    .where(
      and(eq(sessions.userId, userId), exceptSessionId === undefined ? undefined : ne(sessions.id, exceptSessionId)),
    )
    .returning({ id: sessions.id });
  return ended.length;
}

/** Ends every session (or every session of one user), so they have to log in again. Returns how many there were. */
export async function revokeSessions(db: Db, userId?: string): Promise<number> {
  const ended = await db
    .delete(sessions)
    .where(userId === undefined ? undefined : eq(sessions.userId, userId))
    .returning({ id: sessions.id });
  return ended.length;
}

/**
 * The session token a request carries: an `Authorization: Bearer` header (the desktop app) first, else the session
 * cookie (the browser). Null when it carries neither.
 */
export function sessionToken(req: Request): { token: string; bearer: boolean } | null {
  const header = req.get('authorization');
  const match = header === undefined ? null : /^Bearer ([A-Za-z0-9_-]+)$/.exec(header);
  if (match) return { token: match[1]!, bearer: true };
  const cookie: unknown = req.cookies?.[SESSION_COOKIE];
  return typeof cookie === 'string' && cookie !== '' ? { token: cookie, bearer: false } : null;
}

/**
 * 401 { error: 'unauthorized' } unless the request carries a live session token (bearer or cookie) of a user who is not
 * turned off. Sets `req.auth` for everything after it (with the user's own time zone), and notes the session as used
 * when that was over an hour ago, and keeps the browser's user agent of one that has none. A bearer session's expiry
 * moves to 90 days from that use, so the app keeps its login while it is used; a cookie session keeps 90 days from login.
 */
export function requireAuth(deps: Pick<AppDeps, 'db' | 'clock'>): RequestHandler {
  return async (req, _res, next) => {
    const carried = sessionToken(req);
    if (carried) {
      const { token, bearer } = carried;
      const [found] = await deps.db
        .select({
          sessionId: sessions.id,
          userId: users.id,
          role: users.role,
          lastUsedAt: sessions.lastUsedAt,
          userAgent: sessions.userAgent,
          settings: userSettings.data,
        })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .leftJoin(userSettings, eq(userSettings.userId, users.id))
        .where(
          and(
            eq(sessions.tokenHash, hashToken(token)),
            gt(sessions.expiresAt, deps.clock.now()),
            isNull(users.disabledAt),
          ),
        );
      if (found) {
        const now = deps.clock.now();
        // Sessions made before the user agent was stored name their device on their next request.
        const header = req.get('user-agent');
        const userAgent = found.userAgent === null && header ? header.slice(0, USER_AGENT_MAX) : undefined;
        const stale = now.getTime() - found.lastUsedAt.getTime() > LAST_USED_REFRESH_MS;
        if (stale || userAgent !== undefined) {
          await deps.db
            .update(sessions)
            .set({
              ...(stale ? { lastUsedAt: now } : {}),
              ...(stale && bearer ? { expiresAt: new Date(now.getTime() + SESSION_TTL_MS) } : {}),
              ...(userAgent === undefined ? {} : { userAgent }),
            })
            .where(eq(sessions.id, found.sessionId));
        }
        const { sessionId, userId, role } = found;
        req.auth = { sessionId, userId, role, timeZone: readSettings(found.settings).timeZone };
        return next();
      }
    }
    throw new HttpError(401, 'unauthorized');
  };
}
