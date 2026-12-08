import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, lte } from 'drizzle-orm';
import type { RequestHandler } from 'express';
import type { AppDeps } from '../app';
import type { Db } from '../db/client';
import { sessions } from '../db/schema';
import { HttpError } from '../errors';

export const SESSION_COOKIE = 'board_session';
export const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/** The database keeps only the sha256 hex of a session token. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Starts a session and returns its token for the cookie. Expired sessions are swept on the way. */
export async function createSession(db: Db, now: Date): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.delete(sessions).where(lte(sessions.expiresAt, now));
  await db.insert(sessions).values({ tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + SESSION_TTL_MS) });
  return token;
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

/** 401 { error: 'unauthorized' } unless the request carries a live session cookie. */
export function requireAuth(deps: AppDeps): RequestHandler {
  return async (req, _res, next) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token === 'string' && token !== '') {
      const [session] = await deps.db
        .select({ id: sessions.id })
        .from(sessions)
        .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, deps.clock.now())));
      if (session) return next();
    }
    throw new HttpError(401, 'unauthorized');
  };
}
