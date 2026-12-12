import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, lte, ne, or } from 'drizzle-orm';
import type { RequestHandler } from 'express';
import type { AppDeps } from '../app';
import type { Db } from '../db/client';
import { sessions } from '../db/schema';
import { HttpError } from '../errors';

export const SESSION_COOKIE = 'magnetary_session';
export const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/** The database keeps only the sha256 hex of a session token. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * A short sha256 of the password hash. Each session stores the one it was made under, so changing the password
 * (a new MAGNETARY_PASSWORD_HASH) ends every older session without storing anything secret.
 */
export function passwordFingerprint(passwordHash: string): string {
  return createHash('sha256').update(passwordHash).digest('hex').slice(0, 16);
}

/**
 * Starts a session and returns its token for the cookie. Expired sessions, and those made under another
 * password, are swept on the way, so putting an old password hash back never revives them.
 */
export async function createSession(db: Db, now: Date, passwordHash: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const fingerprint = passwordFingerprint(passwordHash);
  await db
    .delete(sessions)
    .where(or(lte(sessions.expiresAt, now), ne(sessions.passwordFingerprint, fingerprint)));
  await db.insert(sessions).values({
    tokenHash: hashToken(token),
    passwordFingerprint: fingerprint,
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
  });
  return token;
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

/** Ends every session, so everybody has to log in again. Returns how many there were. */
export async function revokeSessions(db: Db): Promise<number> {
  const ended = await db.delete(sessions).returning({ id: sessions.id });
  return ended.length;
}

/** 401 { error: 'unauthorized' } unless the request carries a live session cookie made under the current password. */
export function requireAuth(deps: AppDeps): RequestHandler {
  return async (req, _res, next) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token === 'string' && token !== '') {
      const [session] = await deps.db
        .select({ id: sessions.id })
        .from(sessions)
        .where(
          and(
            eq(sessions.tokenHash, hashToken(token)),
            eq(sessions.passwordFingerprint, passwordFingerprint(deps.passwordHash)),
            gt(sessions.expiresAt, deps.clock.now()),
          ),
        );
      if (session) return next();
    }
    throw new HttpError(401, 'unauthorized');
  };
}
