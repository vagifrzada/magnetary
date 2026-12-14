import { DAY_SCHEDULE_KINDS, type DaySchedule, type SubItemNode, type SubItemView } from '@magnetary/shared';
import { sql } from 'drizzle-orm';
import { check, date, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { activeFrom, archivedAt, createdAt, deletedAt, droppedAt, inList } from '../../db/columns';

export const checklistTemplates = pgTable(
  'checklist_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    schedule: jsonb('schedule').$type<DaySchedule>().notNull(),
    activeFrom: activeFrom(),
    archivedAt: archivedAt(),
    deletedAt: deletedAt(),
    createdAt: createdAt(),
  },
  (t) => [check('checklist_templates_schedule_kind', sql`${t.schedule}->>'kind' in (${inList(DAY_SCHEDULE_KINDS)})`)],
);

export const checklistTemplateItems = pgTable(
  'checklist_template_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    templateId: uuid('template_id')
      .notNull()
      .references(() => checklistTemplates.id),
    text: text('text').notNull(),
    // Nodes; items saved before sub-items could nest hold plain texts (`toSubItemNodes` reads both).
    subItems: jsonb('sub_items').$type<(string | SubItemNode)[]>().notNull().default([]),
    position: integer('position').notNull(),
    activeFrom: activeFrom().notNull(),
    // Items are deleted, no longer archived; the column stays for rows archived before.
    archivedAt: archivedAt(),
    deletedAt: deletedAt(),
    createdAt: createdAt(),
  },
  (t) => [index('checklist_template_items_template').on(t.templateId)],
);

export const dayItems = pgTable(
  'day_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    createdFor: date('created_for', { mode: 'string' }).notNull(),
    text: text('text').notNull(),
    /** Copied from the template item when the row is stored, so a later template change never rewrites a day. */
    subItems: jsonb('sub_items').$type<SubItemView[]>().notNull().default([]),
    completedOn: date('completed_on', { mode: 'string' }),
    position: integer('position').notNull().default(0),
    templateItemId: uuid('template_item_id').references(() => checklistTemplateItems.id),
    droppedAt: droppedAt(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('day_items_template_item_day').on(t.templateItemId, t.createdFor),
    check('day_items_dropped_from_template', sql`${t.droppedAt} is null or ${t.templateItemId} is not null`),
  ],
);

export const dayNotes = pgTable('day_notes', {
  date: date('date', { mode: 'string' }).primaryKey(),
  body: text('body').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
