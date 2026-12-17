import { sql } from 'drizzle-orm';
import { date, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './auth';

/** `'a', 'b'` for a check constraint, from a tuple of constants. */
export const inList = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '));

export const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/** Null while the row is live; set when it is archived. */
export const archivedAt = () => timestamp('archived_at', { withTimezone: true });
/**
 * Set when the user deletes a row that stored lists still point at: it is gone everywhere, but the rows copied from it
 * keep their link, so they still behave as copies of a template (never carried over, dropped rather than deleted).
 */
export const deletedAt = () => timestamp('deleted_at', { withTimezone: true });
/** Null while the row is kept; set when the user drops it from a stored list. */
export const droppedAt = () => timestamp('dropped_at', { withTimezone: true });
/** The first day a templated item fills lists; null means switched off. */
export const activeFrom = () => date('active_from', { mode: 'string' });

/** The person a personal row belongs to. Deleting the user deletes the row. */
export const ownerId = () =>
  uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' });
