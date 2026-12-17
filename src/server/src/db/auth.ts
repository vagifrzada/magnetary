import { USER_ROLES, type UserRole } from '@magnetary/shared';
import { sql } from 'drizzle-orm';
import { check, index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, inList } from './columns';

/** A person who logs in. Every personal row elsewhere carries their id in `user_id`. */
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    // Empty only for the owner row a migration made, until bootstrapOwner fills it from the env.
    passwordHash: text('password_hash').notNull().default(''),
    role: text('role').$type<UserRole>().notNull(),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('users_email_unique').on(sql`lower(${t.email})`),
    check('users_role', sql`${t.role} in (${inList(USER_ROLES)})`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tokenHash: text('token_hash').notNull().unique(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    /** The browser's user agent, cut to 300 characters; the device list reads it. */
    userAgent: text('user_agent'),
    /** Bumped by `requireAuth` when it is over an hour old. */
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sessions_user').on(t.userId)],
);

export const AUTH_LINK_KINDS = ['invite', 'reset'] as const;
export type AuthLinkKind = (typeof AUTH_LINK_KINDS)[number];

/** A one-time link: an invite (no user until it is used) or a password reset for one user. */
export const authLinks = pgTable(
  'auth_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').$type<AuthLinkKind>().notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [check('auth_links_kind', sql`${t.kind} in (${inList(AUTH_LINK_KINDS)})`)],
);

/** One row per user; `data` is validated (and defaulted) by the shared settings schema. */
export const userSettings = pgTable('user_settings', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
