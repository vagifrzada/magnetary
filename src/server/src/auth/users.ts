import type { UserRole } from '@magnetary/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { Db, DbExecutor } from '../db/client';
import { sessions, users } from '../db/schema';
import { HttpError, isUniqueViolation } from '../errors';

export type UserRow = typeof users.$inferSelect;

/** Emails are stored as typed after the shared schema lowercased them; the lookup is case-blind anyway. */
export async function userByEmail(db: DbExecutor, email: string): Promise<UserRow | undefined> {
  const [row] = await db
    .select()
    .from(users)
    .where(eq(sql`lower(${users.email})`, email.trim().toLowerCase()));
  return row;
}

/** 409 `email_taken` when the email already has an account. */
export async function createUser(
  db: DbExecutor,
  input: { email: string; name: string; passwordHash: string; role: UserRole },
): Promise<UserRow> {
  try {
    const [row] = await db
      .insert(users)
      .values({ ...input, email: input.email.trim().toLowerCase() })
      .returning();
    return row!;
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'email_taken');
    throw error;
  }
}

/** Sets a new password and ends every session of that user. */
export async function setPassword(db: DbExecutor, userId: string, passwordHash: string): Promise<void> {
  await db.update(users).set({ passwordHash }).where(eq(users.id, userId));
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

/**
 * The migration that added users made one admin with an empty password hash and owned every existing row by it. This
 * completes that row from the env on boot (the owner keeps today's password and gains an email login). An admin that
 * already has a password is left alone.
 */
export async function bootstrapOwner(
  db: Db,
  owner: { email?: string; name?: string; passwordHash?: string },
): Promise<void> {
  const [pending] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.passwordHash, '')))
    .limit(1);
  if (!pending) return;
  if (!owner.email || !owner.passwordHash) {
    throw new Error(
      'Set MAGNETARY_OWNER_EMAIL and MAGNETARY_PASSWORD_HASH in .env to finish setting up the owner account.',
    );
  }
  await db
    .update(users)
    .set({
      email: owner.email.trim().toLowerCase(),
      passwordHash: owner.passwordHash,
      ...(owner.name ? { name: owner.name } : {}),
    })
    .where(eq(users.id, pending.id));
}
