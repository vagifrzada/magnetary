import { sql } from 'drizzle-orm';
import { date, timestamp } from 'drizzle-orm/pg-core';

/** `'a', 'b'` for a check constraint, from a tuple of constants. */
export const inList = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '));

export const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/** Null while the row is live; set when it is archived. */
export const archivedAt = () => timestamp('archived_at', { withTimezone: true });
/** Null while the row is kept; set when the user drops it from a stored list. */
export const droppedAt = () => timestamp('dropped_at', { withTimezone: true });
/** The first day a templated item fills lists; null means switched off. */
export const activeFrom = () => date('active_from', { mode: 'string' });
