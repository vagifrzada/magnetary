import { ACCOUNT_TYPES, BILL_CADENCES, CATEGORY_KINDS, TX_KINDS, type Currency, type DisplayCurrency } from '@board/shared';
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
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const categoryKind = pgEnum('category_kind', CATEGORY_KINDS);
export const accountType = pgEnum('account_type', ACCOUNT_TYPES);
export const txKind = pgEnum('tx_kind', TX_KINDS);
export const billCadence = pgEnum('bill_cadence', BILL_CADENCES);

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const fxRates = pgTable(
  'fx_rates',
  {
    date: date('date', { mode: 'string' }).notNull(),
    code: text('code').notNull(),
    aznPerUnit: numeric('azn_per_unit', { precision: 18, scale: 8, mode: 'number' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.date, t.code] })],
);

export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  tokenHash: text('token_hash').notNull().unique(),
  // A short sha256 of the password hash the session was made under; a new password invalidates it.
  passwordFingerprint: text('password_fingerprint').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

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
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    check('bills_yearly_month', sql`(${t.cadence} = 'yearly') = (${t.dueMonth} is not null)`),
    check('bills_due_day_range', sql`${t.dueDay} between 1 and 31`),
    check('bills_due_month_range', sql`${t.dueMonth} between 1 and 12`),
  ],
);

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
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('tx_bill_month').on(t.billId, t.billMonth),
    check('transactions_original_pair', sql`(${t.originalAmountMinor} is null) = (${t.originalCurrency} is null)`),
  ],
);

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

export const networthSnapshots = pgTable('networth_snapshots', {
  date: date('date', { mode: 'string' }).primaryKey(),
  totalUsdMinor: bigint('total_usd_minor', { mode: 'number' }).notNull(),
  banksUsdMinor: bigint('banks_usd_minor', { mode: 'number' }).notNull(),
  cryptoUsdMinor: bigint('crypto_usd_minor', { mode: 'number' }).notNull(),
});
