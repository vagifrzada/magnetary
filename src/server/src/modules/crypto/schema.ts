import {
  CHAINS,
  SYNC_STATUSES,
  WALLET_FAMILIES,
  type Chain,
  type SyncStatus,
  type WalletFamily,
} from '@magnetary/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { inList, ownerId } from '../../db/columns';
import { accounts } from '../money/schema';

// Crypto wallets. A wallet is an account of type 'wallet'; token amounts are raw integer strings plus decimals.

export const wallets = pgTable(
  'wallets',
  {
    accountId: uuid('account_id').primaryKey(),
    userId: ownerId(),
    family: text('family').$type<WalletFamily>().notNull(),
    address: text('address').notNull(),
  },
  (t) => [
    unique('wallets_account_user').on(t.accountId, t.userId),
    foreignKey({
      name: 'wallets_account_fk',
      columns: [t.accountId, t.userId],
      foreignColumns: [accounts.id, accounts.userId],
    }),
    uniqueIndex('wallets_family_address').on(t.userId, t.family, t.address),
    check('wallets_family', sql`${t.family} in (${inList(WALLET_FAMILIES)})`),
  ],
);

export const walletChains = pgTable(
  'wallet_chains',
  {
    walletId: uuid('wallet_id').notNull(),
    userId: ownerId(),
    chain: text('chain').$type<Chain>().notNull(),
    status: text('status').$type<SyncStatus>().notNull().default('queued'),
    error: text('error'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    historyDone: boolean('history_done').notNull().default(false),
    // Where the provider's history paging stopped; opaque to everything except that provider.
    cursor: text('cursor'),
  },
  (t) => [
    foreignKey({
      name: 'wallet_chains_wallet_fk',
      columns: [t.walletId, t.userId],
      foreignColumns: [wallets.accountId, wallets.userId],
    }).onDelete('cascade'),
    primaryKey({ columns: [t.walletId, t.chain] }),
    check('wallet_chains_chain', sql`${t.chain} in (${inList(CHAINS)})`),
    check('wallet_chains_status', sql`${t.status} in (${inList(SYNC_STATUSES)})`),
  ],
);

const rawAmount = (name: string) => numeric(name, { precision: 78, scale: 0, mode: 'string' });

export const walletTokens = pgTable(
  'wallet_tokens',
  {
    walletId: uuid('wallet_id').notNull(),
    userId: ownerId(),
    chain: text('chain').$type<Chain>().notNull(),
    token: text('token').notNull(),
    symbol: text('symbol').notNull(),
    name: text('name').notNull(),
    decimals: integer('decimals').notNull(),
    logo: text('logo'),
    amountRaw: rawAmount('amount_raw').notNull(),
    priceUsd: doublePrecision('price_usd'),
    valueUsdMinor: bigint('value_usd_minor', { mode: 'number' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'wallet_tokens_wallet_fk',
      columns: [t.walletId, t.userId],
      foreignColumns: [wallets.accountId, wallets.userId],
    }).onDelete('cascade'),
    primaryKey({ columns: [t.walletId, t.chain, t.token] }),
  ],
);

export const walletTransfers = pgTable(
  'wallet_transfers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    walletId: uuid('wallet_id').notNull(),
    userId: ownerId(),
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
    foreignKey({
      name: 'wallet_transfers_wallet_fk',
      columns: [t.walletId, t.userId],
      foreignColumns: [wallets.accountId, wallets.userId],
    }).onDelete('cascade'),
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
    logo: text('logo'),
  },
  (t) => [primaryKey({ columns: [t.chain, t.token] })],
);

// A token a user hid or showed by hand. No row means 'auto'.
export const tokenModes = pgTable(
  'token_modes',
  {
    userId: ownerId(),
    chain: text('chain').$type<Chain>().notNull(),
    token: text('token').notNull(),
    mode: text('mode').$type<'hidden' | 'shown'>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.chain, t.token] }),
    check('token_modes_mode', sql`${t.mode} in ('hidden', 'shown')`),
  ],
);

// A token's USD price on a day, looked up once for the wallet's worth over time. A null price was asked for and not found.
export const cryptoDayPrices = pgTable(
  'crypto_day_prices',
  {
    priceId: text('price_id').notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    priceUsd: doublePrecision('price_usd'),
  },
  (t) => [primaryKey({ columns: [t.priceId, t.day] })],
);
