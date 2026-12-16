import { and, eq, gt, isNull } from 'drizzle-orm';
import { type AuthLinkKind, authLinks } from '../db/auth';
import type { DbExecutor } from '../db/client';
import { HttpError } from '../errors';
import { hashToken, newToken } from './sessions';

const DAY_MS = 24 * 60 * 60 * 1000;
export const LINK_TTL_MS: Record<AuthLinkKind, number> = { invite: 7 * DAY_MS, reset: DAY_MS };

/** Stores a new one-time link and returns its token (only the hash is kept). */
export async function createLink(
  db: DbExecutor,
  input: { kind: AuthLinkKind; userId?: string; createdBy: string; now: Date },
): Promise<string> {
  const token = newToken();
  await db.insert(authLinks).values({
    kind: input.kind,
    tokenHash: hashToken(token),
    userId: input.userId ?? null,
    createdBy: input.createdBy,
    expiresAt: new Date(input.now.getTime() + LINK_TTL_MS[input.kind]),
  });
  return token;
}

function usable(token: string, now: Date) {
  return and(eq(authLinks.tokenHash, hashToken(token)), isNull(authLinks.usedAt), gt(authLinks.expiresAt, now));
}

/** The link while it can still be used, else null (unknown, used or expired). */
export async function peekLink(
  db: DbExecutor,
  token: string,
  now: Date,
): Promise<{ kind: AuthLinkKind; userId: string | null } | null> {
  const [row] = await db
    .select({ kind: authLinks.kind, userId: authLinks.userId })
    .from(authLinks)
    .where(usable(token, now));
  return row ?? null;
}

/**
 * Locks a usable link of `kind` and marks it used (with `userId` once an invite made the user). Call inside a
 * transaction: a failure after it rolls the use back. 410 `link_expired` when it is unknown, used, expired or another
 * kind.
 */
export async function consumeLink(
  tx: DbExecutor,
  token: string,
  kind: AuthLinkKind,
  now: Date,
): Promise<{ id: string; userId: string | null }> {
  const [row] = await tx
    .select({ id: authLinks.id, userId: authLinks.userId })
    .from(authLinks)
    .where(and(usable(token, now), eq(authLinks.kind, kind)))
    .for('update');
  if (!row) throw new HttpError(410, 'link_expired');
  await tx.update(authLinks).set({ usedAt: now }).where(eq(authLinks.id, row.id));
  return row;
}
