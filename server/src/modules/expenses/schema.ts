import { BILL_CADENCES, type Currency } from '@magnetary/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  date,
  foreignKey,
  index,
  primaryKey,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { activeFrom, archivedAt, createdAt, droppedAt, ownerId } from '../../db/columns';
import { accounts, categories } from '../money/schema';

export const billCadence = pgEnum('bill_cadence', BILL_CADENCES);

export const bills = pgTable(
  'bills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: ownerId(),
    name: text('name').notNull(),
    // Null when the amount changes from month to month.
    amountMinor: bigint('amount_minor', { mode: 'number' }),
    currency: text('currency').$type<Currency>().notNull(),
    categoryId: uuid('category_id').notNull(),
    accountId: uuid('account_id'),
    cadence: billCadence('cadence').notNull(),
    dueDay: integer('due_day').notNull(),
    dueMonth: integer('due_month'),
    activeFrom: activeFrom(),
    archivedAt: archivedAt(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('bills_id_user').on(t.id, t.userId),
    foreignKey({
      name: 'bills_category_fk',
      columns: [t.categoryId, t.userId],
      foreignColumns: [categories.id, categories.userId],
    }),
    // The SQL deletes with SET NULL (account_id) only, so user_id is never nulled.
    foreignKey({
      name: 'bills_account_fk',
      columns: [t.accountId, t.userId],
      foreignColumns: [accounts.id, accounts.userId],
    }).onDelete('set null'),
    check('bills_yearly_month', sql`(${t.cadence} = 'yearly') = (${t.dueMonth} is not null)`),
    check('bills_due_day_range', sql`${t.dueDay} between 1 and 31`),
    check('bills_due_month_range', sql`${t.dueMonth} between 1 and 12`),
  ],
);

/**
 * A bill's entry in one month's stored list, copied from the bill when the list is filled so later edits never change
 * it. `billId` is null for a one-off.
 */
export const monthBills = pgTable(
  'month_bills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: ownerId(),
    month: text('month').notNull(),
    billId: uuid('bill_id'),
    name: text('name').notNull(),
    // Null when the amount changes from month to month.
    amountMinor: bigint('amount_minor', { mode: 'number' }),
    currency: text('currency').$type<Currency>().notNull(),
    categoryId: uuid('category_id').notNull(),
    accountId: uuid('account_id'),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    droppedAt: droppedAt(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('month_bills_id_user').on(t.id, t.userId),
    foreignKey({
      name: 'month_bills_bill_fk',
      columns: [t.billId, t.userId],
      foreignColumns: [bills.id, bills.userId],
    }),
    foreignKey({
      name: 'month_bills_category_fk',
      columns: [t.categoryId, t.userId],
      foreignColumns: [categories.id, categories.userId],
    }),
    // The SQL deletes with SET NULL (account_id) only, so user_id is never nulled.
    foreignKey({
      name: 'month_bills_account_fk',
      columns: [t.accountId, t.userId],
      foreignColumns: [accounts.id, accounts.userId],
    }).onDelete('set null'),
    uniqueIndex('month_bills_bill_month').on(t.billId, t.month),
    index('month_bills_month').on(t.userId, t.month),
    check('month_bills_due_in_month', sql`to_char(${t.dueDate}, 'YYYY-MM') = ${t.month}`),
    check('month_bills_amount_positive', sql`${t.amountMinor} > 0`),
    check('month_bills_dropped_from_bill', sql`${t.droppedAt} is null or ${t.billId} is not null`),
  ],
);

/** A month's markdown note, one row per month that has one. */
export const monthNotes = pgTable(
  'month_notes',
  {
    userId: ownerId(),
    month: text('month').notNull(),
    body: text('body').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.month] })],
);
