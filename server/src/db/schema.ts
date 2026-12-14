import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { createdAt } from './columns';

export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  tokenHash: text('token_hash').notNull().unique(),
  // A short sha256 of the password hash the session was made under; a new password invalidates it.
  passwordFingerprint: text('password_fingerprint').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

export * from '../modules/checklist/schema';
export * from '../modules/crypto/schema';
export * from '../modules/expenses/schema';
export * from '../modules/goals/schema';
export * from '../modules/money/schema';
export * from '../modules/quotes/schema';
export * from '../modules/weather/schema';
