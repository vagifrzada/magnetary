import { BILL_CADENCES, type Currency } from '@board/shared';
import { sql } from 'drizzle-orm';
import { bigint, check, integer, pgEnum, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { activeFrom, archivedAt, createdAt } from '../../db/columns';
import { accounts, categories } from '../money/schema';

export const billCadence = pgEnum('bill_cadence', BILL_CADENCES);

export const bills = pgTable(
  'bills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    currency: text('currency').$type<Currency>().notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id),
    accountId: uuid('account_id').references(() => accounts.id),
    cadence: billCadence('cadence').notNull(),
    dueDay: integer('due_day').notNull(),
    dueMonth: integer('due_month'),
    activeFrom: activeFrom(),
    archivedAt: archivedAt(),
    createdAt: createdAt(),
  },
  (t) => [
    check('bills_yearly_month', sql`(${t.cadence} = 'yearly') = (${t.dueMonth} is not null)`),
    check('bills_due_day_range', sql`${t.dueDay} between 1 and 31`),
    check('bills_due_month_range', sql`${t.dueMonth} between 1 and 12`),
  ],
);
