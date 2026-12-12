import { GOAL_KINDS } from '@magnetary/shared';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { archivedAt, createdAt, inList } from '../../db/columns';

/** A goal for one week, month or year. Target and progress are decimals stored as integer hundredths. */
export const goals = pgTable(
  'goals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull(),
    period: text('period').notNull(),
    title: text('title').notNull(),
    targetHundredths: bigint('target_hundredths', { mode: 'number' }),
    unit: text('unit').notNull().default(''),
    currentHundredths: bigint('current_hundredths', { mode: 'number' }).notNull().default(0),
    done: boolean('done').notNull().default(false),
    position: integer('position').notNull().default(0),
    archivedAt: archivedAt(),
    // The goal this one was copied from into the next period; a goal is copied at most once.
    movedFrom: uuid('moved_from').references((): AnyPgColumn => goals.id),
    createdAt: createdAt(),
  },
  (t) => [
    check('goals_kind', sql`${t.kind} in (${inList(GOAL_KINDS)})`),
    check('goals_target_positive', sql`${t.targetHundredths} is null or ${t.targetHundredths} > 0`),
    check('goals_current_not_negative', sql`${t.currentHundredths} >= 0`),
    check('goals_unit_needs_target', sql`${t.unit} = '' or ${t.targetHundredths} is not null`),
    uniqueIndex('goals_moved_from_unique').on(t.movedFrom),
    index('goals_period_idx').on(t.kind, t.period, t.position),
  ],
);
