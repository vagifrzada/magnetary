import { date, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/** The quote of the day for each app-zone date that has one, as ZenQuotes gave it. */
export const dailyQuotes = pgTable('daily_quotes', {
  day: date('day', { mode: 'string' }).primaryKey(),
  text: text('text').notNull(),
  author: text('author').notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
});
