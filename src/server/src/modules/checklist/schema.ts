import { DAY_SCHEDULE_KINDS, type DaySchedule, type SubItemNode, type SubItemView } from '@magnetary/shared';
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { activeFrom, archivedAt, createdAt, deletedAt, droppedAt, inList, ownerId } from '../../db/columns';

export const checklistTemplates = pgTable(
  'checklist_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: ownerId(),
    name: text('name').notNull(),
    schedule: jsonb('schedule').$type<DaySchedule>().notNull(),
    activeFrom: activeFrom(),
    archivedAt: archivedAt(),
    deletedAt: deletedAt(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('checklist_templates_id_user').on(t.id, t.userId),
    index('checklist_templates_user').on(t.userId),
    check('checklist_templates_schedule_kind', sql`${t.schedule}->>'kind' in (${inList(DAY_SCHEDULE_KINDS)})`),
  ],
);

export const checklistTemplateItems = pgTable(
  'checklist_template_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: ownerId(),
    templateId: uuid('template_id').notNull(),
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
  (t) => [
    unique('checklist_template_items_id_user').on(t.id, t.userId),
    foreignKey({
      name: 'checklist_template_items_template_fk',
      columns: [t.templateId, t.userId],
      foreignColumns: [checklistTemplates.id, checklistTemplates.userId],
    }),
    index('checklist_template_items_template').on(t.templateId),
  ],
);

export const dayItems = pgTable(
  'day_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: ownerId(),
    createdFor: date('created_for', { mode: 'string' }).notNull(),
    text: text('text').notNull(),
    /** Copied from the template item when the row is stored, so a later template change never rewrites a day. */
    subItems: jsonb('sub_items').$type<SubItemView[]>().notNull().default([]),
    completedOn: date('completed_on', { mode: 'string' }),
    /** The moment the to-do was ticked (null before the column existed, and while it is not ticked). */
    completedAt: timestamp('completed_at', { withTimezone: true }),
    position: integer('position').notNull().default(0),
    templateItemId: uuid('template_item_id'),
    droppedAt: droppedAt(),
    /**
     * The day whose checklist was archived with this to-do in it (Archive checklist), so it lists under that day's
     * Archived fold; null while it is live. An archived to-do is on no day and carries nowhere until it is restored.
     */
    archivedFor: date('archived_for', { mode: 'string' }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'day_items_template_item_fk',
      columns: [t.templateItemId, t.userId],
      foreignColumns: [checklistTemplateItems.id, checklistTemplateItems.userId],
    }),
    index('day_items_user_day').on(t.userId, t.createdFor),
    uniqueIndex('day_items_template_item_day').on(t.templateItemId, t.createdFor),
    check('day_items_dropped_from_template', sql`${t.droppedAt} is null or ${t.templateItemId} is not null`),
  ],
);

export const dayNotes = pgTable(
  'day_notes',
  {
    userId: ownerId(),
    date: date('date', { mode: 'string' }).notNull(),
    body: text('body').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] })],
);
