import { ACCOUNT_TYPES, CATEGORY_KINDS, TX_KINDS, type Currency, type DisplayCurrency } from '@magnetary/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt } from '../../db/columns';
import { bills, monthBills } from '../expenses/schema';

export const categoryKind = pgEnum('category_kind', CATEGORY_KINDS);
export const accountType = pgEnum('account_type', ACCOUNT_TYPES);
export const txKind = pgEnum('tx_kind', TX_KINDS);

export const fxRates = pgTable(
  'fx_rates',
  {
    date: date('date', { mode: 'string' }).notNull(),
    code: text('code').notNull(),
    aznPerUnit: numeric('azn_per_unit', { precision: 18, scale: 8, mode: 'number' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.date, t.code] })],
);

export const categories = pgTable(
  'categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull().unique(),
    kind: categoryKind('kind').notNull(),
    limitMinor: bigint('limit_minor', { mode: 'number' }),
    limitCurrency: text('limit_currency').$type<DisplayCurrency>(),
    position: integer('position').notNull().default(0),
    archived: boolean('archived').notNull().default(false),
  },
  (t) => [
    check('categories_limit_pair', sql`(${t.limitMinor} is null) = (${t.limitCurrency} is null)`),
    check('categories_limit_currency', sql`${t.limitCurrency} in ('USD', 'AZN')`),
  ],
);

export const accounts = pgTable('accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  type: accountType('type').notNull(),
  currency: text('currency').$type<Currency>().notNull(),
  openingBalanceMinor: bigint('opening_balance_minor', { mode: 'number' }).notNull(),
  openedOn: date('opened_on', { mode: 'string' }).notNull(),
  archived: boolean('archived').notNull().default(false),
  createdAt: createdAt(),
});

export const transactions = pgTable(
  'transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id),
    kind: txKind('kind').notNull(),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    originalAmountMinor: bigint('original_amount_minor', { mode: 'number' }),
    originalCurrency: text('original_currency').$type<Currency>(),
    categoryId: uuid('category_id').references(() => categories.id),
    date: date('date', { mode: 'string' }).notNull(),
    note: text('note').notNull().default(''),
    transferGroupId: uuid('transfer_group_id'),
    billId: uuid('bill_id').references(() => bills.id, { onDelete: 'set null' }),
    billMonth: text('bill_month'),
    monthBillId: uuid('month_bill_id').references(() => monthBills.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('tx_bill_month').on(t.billId, t.billMonth),
    uniqueIndex('tx_month_bill').on(t.monthBillId),
    check('transactions_original_pair', sql`(${t.originalAmountMinor} is null) = (${t.originalCurrency} is null)`),
  ],
);

export const networthSnapshots = pgTable('networth_snapshots', {
  date: date('date', { mode: 'string' }).primaryKey(),
  totalUsdMinor: bigint('total_usd_minor', { mode: 'number' }).notNull(),
  banksUsdMinor: bigint('banks_usd_minor', { mode: 'number' }).notNull(),
  cryptoUsdMinor: bigint('crypto_usd_minor', { mode: 'number' }).notNull(),
});
