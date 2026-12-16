import { ACCOUNT_TYPES, CATEGORY_KINDS, TX_KINDS, type Currency, type DisplayCurrency } from '@magnetary/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, ownerId } from '../../db/columns';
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
    userId: ownerId(),
    name: text('name').notNull(),
    kind: categoryKind('kind').notNull(),
    limitMinor: bigint('limit_minor', { mode: 'number' }),
    limitCurrency: text('limit_currency').$type<DisplayCurrency>(),
    position: integer('position').notNull().default(0),
    archived: boolean('archived').notNull().default(false),
  },
  (t) => [
    unique('categories_user_name').on(t.userId, t.name),
    unique('categories_id_user').on(t.id, t.userId),
    check('categories_limit_pair', sql`(${t.limitMinor} is null) = (${t.limitCurrency} is null)`),
    check('categories_limit_currency', sql`${t.limitCurrency} in ('USD', 'AZN')`),
  ],
);

/** The user's own labels for expenses and income, shown as #name. Carried by `transactions.tag_ids`. */
export const tags = pgTable(
  'tags',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: ownerId(),
    name: text('name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique('tags_id_user').on(t.id, t.userId), uniqueIndex('tags_user_name').on(t.userId, sql`lower(${t.name})`)],
);

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: ownerId(),
    name: text('name').notNull(),
    type: accountType('type').notNull(),
    currency: text('currency').$type<Currency>().notNull(),
    openingBalanceMinor: bigint('opening_balance_minor', { mode: 'number' }).notNull(),
    openedOn: date('opened_on', { mode: 'string' }).notNull(),
    archived: boolean('archived').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [unique('accounts_id_user').on(t.id, t.userId)],
);

export const transactions = pgTable(
  'transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: ownerId(),
    accountId: uuid('account_id').notNull(),
    kind: txKind('kind').notNull(),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    originalAmountMinor: bigint('original_amount_minor', { mode: 'number' }),
    originalCurrency: text('original_currency').$type<Currency>(),
    categoryId: uuid('category_id'),
    /**
     * Extra categories: more categories of the row's kind, labels only (the amount counts in `category_id` alone). An
     * array has no foreign key, so every write checks them against the user's categories and deleting a category
     * rewrites them.
     */
    extraCategoryIds: uuid('extra_category_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** The user's tags on the row (expense and income only); same story: checked on write, rewritten on tag delete. */
    tagIds: uuid('tag_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    date: date('date', { mode: 'string' }).notNull(),
    note: text('note').notNull().default(''),
    transferGroupId: uuid('transfer_group_id'),
    billId: uuid('bill_id'),
    billMonth: text('bill_month'),
    monthBillId: uuid('month_bill_id'),
    createdAt: createdAt(),
  },
  (t) => [
    // Composite keys: a row can only point at rows of its own user. The SQL deletes with SET NULL (bill_id) only.
    foreignKey({
      name: 'transactions_account_fk',
      columns: [t.accountId, t.userId],
      foreignColumns: [accounts.id, accounts.userId],
    }),
    foreignKey({
      name: 'transactions_category_fk',
      columns: [t.categoryId, t.userId],
      foreignColumns: [categories.id, categories.userId],
    }),
    foreignKey({
      name: 'transactions_bill_fk',
      columns: [t.billId, t.userId],
      foreignColumns: [bills.id, bills.userId],
    }).onDelete('set null'),
    foreignKey({
      name: 'transactions_month_bill_fk',
      columns: [t.monthBillId, t.userId],
      foreignColumns: [monthBills.id, monthBills.userId],
    }),
    index('transactions_user_date').on(t.userId, t.date),
    uniqueIndex('tx_bill_month').on(t.billId, t.billMonth),
    uniqueIndex('tx_month_bill').on(t.monthBillId),
    check('transactions_original_pair', sql`(${t.originalAmountMinor} is null) = (${t.originalCurrency} is null)`),
  ],
);

export const networthSnapshots = pgTable(
  'networth_snapshots',
  {
    userId: ownerId(),
    date: date('date', { mode: 'string' }).notNull(),
    totalUsdMinor: bigint('total_usd_minor', { mode: 'number' }).notNull(),
    banksUsdMinor: bigint('banks_usd_minor', { mode: 'number' }).notNull(),
    cryptoUsdMinor: bigint('crypto_usd_minor', { mode: 'number' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] })],
);
