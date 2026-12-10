import {
  ACCOUNT_TYPES,
  BILL_CADENCES,
  CATEGORY_KINDS,
  CHAINS,
  SYNC_STATUSES,
  TX_KINDS,
  WALLET_FAMILIES,
  type Chain,
  type Currency,
  type DisplayCurrency,
  type SyncStatus,
  type WalletFamily,
} from '@board/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  index,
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

/** `'a', 'b'` for a check constraint, from a tuple of constants. */
const inList = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '));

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

// Crypto wallets. A wallet is an account of type 'wallet'; token amounts are raw integer strings plus decimals.

export const wallets = pgTable(
  'wallets',
  {
    accountId: uuid('account_id')
      .primaryKey()
      .references(() => accounts.id),
    family: text('family').$type<WalletFamily>().notNull(),
    address: text('address').notNull(),
  },
  (t) => [
    uniqueIndex('wallets_family_address').on(t.family, t.address),
    check('wallets_family', sql`${t.family} in (${inList(WALLET_FAMILIES)})`),
  ],
);

export const walletChains = pgTable(
  'wallet_chains',
  {
    walletId: uuid('wallet_id')
      .notNull()
      .references(() => wallets.accountId, { onDelete: 'cascade' }),
    chain: text('chain').$type<Chain>().notNull(),
    status: text('status').$type<SyncStatus>().notNull().default('queued'),
    error: text('error'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    historyDone: boolean('history_done').notNull().default(false),
    // Where the provider's history paging stopped; opaque to everything except that provider.
    cursor: text('cursor'),
  },
  (t) => [
    primaryKey({ columns: [t.walletId, t.chain] }),
    check('wallet_chains_chain', sql`${t.chain} in (${inList(CHAINS)})`),
    check('wallet_chains_status', sql`${t.status} in (${inList(SYNC_STATUSES)})`),
  ],
);

const rawAmount = (name: string) => numeric(name, { precision: 78, scale: 0, mode: 'string' });

export const walletTokens = pgTable(
  'wallet_tokens',
  {
    walletId: uuid('wallet_id')
      .notNull()
      .references(() => wallets.accountId, { onDelete: 'cascade' }),
    chain: text('chain').$type<Chain>().notNull(),
    token: text('token').notNull(),
    symbol: text('symbol').notNull(),
    name: text('name').notNull(),
    decimals: integer('decimals').notNull(),
    amountRaw: rawAmount('amount_raw').notNull(),
    priceUsd: doublePrecision('price_usd'),
    valueUsdMinor: bigint('value_usd_minor', { mode: 'number' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.walletId, t.chain, t.token] })],
);

export const walletTransfers = pgTable(
  'wallet_transfers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    walletId: uuid('wallet_id')
      .notNull()
      .references(() => wallets.accountId, { onDelete: 'cascade' }),
    chain: text('chain').$type<Chain>().notNull(),
    txId: text('tx_id').notNull(),
    // Tells apart several transfers inside one transaction.
    seq: text('seq').notNull(),
    token: text('token').notNull(),
    symbol: text('symbol').notNull(),
    decimals: integer('decimals').notNull(),
    direction: text('direction').$type<'in' | 'out'>().notNull(),
    // Always positive; the direction says which way it moved.
    amountRaw: rawAmount('amount_raw').notNull(),
    at: timestamp('at', { withTimezone: true }).notNull(),
    usdMinor: bigint('usd_minor', { mode: 'number' }),
    priceStatus: text('price_status').$type<'pending' | 'priced' | 'missing'>().notNull().default('pending'),
  },
  (t) => [
    uniqueIndex('wallet_transfers_unique').on(t.walletId, t.chain, t.txId, t.seq),
    index('wallet_transfers_tx').on(t.chain, t.txId),
    check('wallet_transfers_direction', sql`${t.direction} in ('in', 'out')`),
    check('wallet_transfers_price_status', sql`${t.priceStatus} in ('pending', 'priced', 'missing')`),
  ],
);

// Name, symbol and decimals of EVM tokens, so each contract is looked up once.
export const tokenMeta = pgTable(
  'token_meta',
  {
    chain: text('chain').$type<Chain>().notNull(),
    token: text('token').notNull(),
    symbol: text('symbol').notNull(),
    name: text('name').notNull(),
    decimals: integer('decimals').notNull(),
  },
  (t) => [primaryKey({ columns: [t.chain, t.token] })],
);

// A token the owner hid or showed by hand. No row means 'auto'.
export const tokenModes = pgTable(
  'token_modes',
  {
    chain: text('chain').$type<Chain>().notNull(),
    token: text('token').notNull(),
    mode: text('mode').$type<'hidden' | 'shown'>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.chain, t.token] }),
    check('token_modes_mode', sql`${t.mode} in ('hidden', 'shown')`),
  ],
);
