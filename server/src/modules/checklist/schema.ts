import { date, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { createdAt } from '../../db/columns';

export const dayItems = pgTable('day_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  createdFor: date('created_for', { mode: 'string' }).notNull(),
  text: text('text').notNull(),
  completedOn: date('completed_on', { mode: 'string' }),
  position: integer('position').notNull().default(0),
  createdAt: createdAt(),
});

export const dayNotes = pgTable('day_notes', {
  date: date('date', { mode: 'string' }).primaryKey(),
  body: text('body').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
