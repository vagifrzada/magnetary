// The tables as the migrations in src/server/migrations leave them, for the tests to set rows up and look at them.
import { ACCOUNT_TYPES, BILL_CADENCES, type CalculatorCosts, type CalculatorInputs, CATEGORY_KINDS, CHAINS, type Chain, type Currency, DAY_SCHEDULE_KINDS, type DaySchedule, type DisplayCurrency, GOAL_KINDS, SYNC_STATUSES, type SubItemNode, type SubItemView, type SyncStatus, TRADE_SIDES, type TradeSide, TX_KINDS, USER_ROLES, type UserRole, WALLET_FAMILIES, type WalletFamily } from '@magnetary/shared';
import { sql } from 'drizzle-orm';
import { bigint, boolean, check, date, doublePrecision, foreignKey, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

/** `'a', 'b'` for a check constraint, from a tuple of constants. */
export const inList = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '));

export const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/** Null while the row is live; set when it is archived. */
export const archivedAt = () => timestamp('archived_at', { withTimezone: true });
/**
 * Set when the user deletes a row that stored lists still point at: it is gone everywhere, but the rows copied from it
 * keep their link, so they still behave as copies of a template (never carried over, dropped rather than deleted).
 */
export const deletedAt = () => timestamp('deleted_at', { withTimezone: true });
/** Null while the row is kept; set when the user drops it from a stored list. */
export const droppedAt = () => timestamp('dropped_at', { withTimezone: true });
/** The first day a templated item fills lists; null means switched off. */
export const activeFrom = () => date('active_from', { mode: 'string' });

/** The person a personal row belongs to. Deleting the user deletes the row. */
export const ownerId = () =>
  uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' });

/** A person who logs in. Every personal row elsewhere carries their id in `user_id`. */
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    // Empty only for the owner row a migration made, until bootstrapOwner fills it from the env.
    passwordHash: text('password_hash').notNull().default(''),
    role: text('role').$type<UserRole>().notNull(),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('users_email_unique').on(sql`lower(${t.email})`),
    check('users_role', sql`${t.role} in (${inList(USER_ROLES)})`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tokenHash: text('token_hash').notNull().unique(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    /** The browser's user agent, cut to 300 characters; the device list reads it. */
    userAgent: text('user_agent'),
    /** Bumped by `requireAuth` when it is over an hour old. */
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sessions_user').on(t.userId)],
);

export const AUTH_LINK_KINDS = ['invite', 'reset'] as const;
export type AuthLinkKind = (typeof AUTH_LINK_KINDS)[number];

/** A one-time link: an invite (no user until it is used) or a password reset for one user. */
export const authLinks = pgTable(
  'auth_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').$type<AuthLinkKind>().notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [check('auth_links_kind', sql`${t.kind} in (${inList(AUTH_LINK_KINDS)})`)],
);

/** One row per user; `data` is validated (and defaulted) by the shared settings schema. */
export const userSettings = pgTable('user_settings', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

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
    index('transactions_account').on(t.accountId),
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
    index('day_items_carried')
      .on(t.userId, t.completedOn)
      .where(sql`${t.templateItemId} is null and ${t.archivedFor} is null`),
    index('day_items_archived').on(t.userId, t.archivedFor).where(sql`${t.archivedFor} is not null`),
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

/** A goal for one week, month or year. Target and progress are decimals stored as integer hundredths. */
export const goals = pgTable(
  'goals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: ownerId(),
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
    movedFrom: uuid('moved_from'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('goals_id_user').on(t.id, t.userId),
    foreignKey({ name: 'goals_moved_from_fk', columns: [t.movedFrom, t.userId], foreignColumns: [t.id, t.userId] }),
    check('goals_kind', sql`${t.kind} in (${inList(GOAL_KINDS)})`),
    check('goals_target_positive', sql`${t.targetHundredths} is null or ${t.targetHundredths} > 0`),
    check('goals_current_not_negative', sql`${t.currentHundredths} >= 0`),
    check('goals_unit_needs_target', sql`${t.unit} = '' or ${t.targetHundredths} is not null`),
    uniqueIndex('goals_moved_from_unique').on(t.movedFrom),
    index('goals_period_idx').on(t.userId, t.kind, t.period, t.position),
  ],
);

/** One trading result in USD cents: a trade (coin and side) or a whole day's (neither). */
export const trades = pgTable(
  'trades',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: ownerId(),
    date: date('date', { mode: 'string' }).notNull(),
    symbol: text('symbol'),
    side: text('side').$type<TradeSide>(),
    pnlMinor: bigint('pnl_minor', { mode: 'number' }).notNull(),
    feeMinor: bigint('fee_minor', { mode: 'number' }).notNull().default(0),
    marginMinor: bigint('margin_minor', { mode: 'number' }),
    leverage: integer('leverage'),
    note: text('note').notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [
    unique('trades_id_user').on(t.id, t.userId),
    check('trades_side', sql`${t.side} in (${inList(TRADE_SIDES)})`),
    check(
      'trades_whole_day',
      sql`(${t.symbol} is null) = (${t.side} is null) and (${t.symbol} is not null or (${t.marginMinor} is null and ${t.leverage} is null))`,
    ),
    check('trades_fee_not_negative', sql`${t.feeMinor} >= 0`),
    check('trades_margin_positive', sql`${t.marginMinor} > 0`),
    check('trades_leverage_positive', sql`${t.leverage} > 0`),
    index('trades_user_date').on(t.userId, t.date),
  ],
);

/** An image on a result; its file is in the storage bucket. Without a trade it is unused and gets cleared. */
export const tradeImages = pgTable(
  'trade_images',
  {
    id: uuid('id').primaryKey(),
    userId: ownerId(),
    tradeId: uuid('trade_id'),
    contentType: text('content_type').notNull(),
    sha256: text('sha256').notNull(),
    createdAt: createdAt(),
    stored: boolean('stored').notNull().default(false),
  },
  (t) => [
    foreignKey({
      columns: [t.tradeId, t.userId],
      foreignColumns: [trades.id, trades.userId],
      name: 'trade_images_trade_fk',
    }),
    index('trade_images_trade').on(t.tradeId),
    index('trade_images_unused').on(t.userId).where(sql`${t.tradeId} is null`),
  ],
);

export const tradingNotes = pgTable(
  'trading_notes',
  {
    userId: ownerId(),
    date: date('date', { mode: 'string' }).notNull(),
    body: text('body').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] })],
);

export const tradingPlans = pgTable('trading_plans', {
  userId: ownerId().primaryKey(),
  capitalMinor: bigint('capital_minor', { mode: 'number' }),
  monthTargetMinor: bigint('month_target_minor', { mode: 'number' }),
  dayLossLimitMinor: bigint('day_loss_limit_minor', { mode: 'number' }),
  balanceStartMinor: bigint('balance_start_minor', { mode: 'number' }),
  dayRiskBp: integer('day_risk_bp'),
});

/** A position size kept from the calculator: what was typed and the costs it was worked out with. */
export const tradingSetups = pgTable(
  'trading_setups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: ownerId(),
    inputs: jsonb('inputs').$type<CalculatorInputs>().notNull(),
    costs: jsonb('costs').$type<CalculatorCosts>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('trading_setups_user').on(t.userId, t.createdAt)],
);

/** What the assistant made of a period's results and notes, the last one of each period. */
export const tradingReviews = pgTable(
  'trading_reviews',
  {
    userId: ownerId(),
    kind: text('kind').notNull(),
    period: text('period').notNull(),
    body: jsonb('body').notNull(),
    basis: text('basis').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.kind, t.period] }),
    check('trading_reviews_kind', sql`${t.kind} in ('day', 'week', 'month', 'year')`),
  ],
);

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

/** The quote of the day for each app-zone date that has one, as ZenQuotes gave it. */
export const dailyQuotes = pgTable('daily_quotes', {
  day: date('day', { mode: 'string' }).primaryKey(),
  text: text('text').notNull(),
  author: text('author').notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
});

/** What the weather tile needs of a forecast, in °C and km/h, today first. */
export type WeatherReport = {
  current: {
    temperature: number;
    feelsLike: number;
    code: number;
    isDay: boolean;
    windKmh: number;
    humidity: number;
  };
  days: {
    date: string;
    code: number;
    high: number;
    low: number;
    rainChance: number | null;
    sunrise: string;
    sunset: string;
  }[];
};

/** The latest forecast for each place (`placeKey`, "latitude,longitude"), as Open-Meteo gave it and was reduced. */
export const weatherReports = pgTable('weather_reports', {
  placeKey: text('place_key').primaryKey(),
  report: jsonb('report').$type<WeatherReport>().notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Each person's assistant use per month (`YYYY-MM` in their own time zone), checked against `LLM_MONTHLY_TOKENS`. */
export const llmUsage = pgTable(
  'llm_usage',
  {
    userId: ownerId(),
    month: text('month').notNull(),
    inputTokens: bigint('input_tokens', { mode: 'number' }).notNull().default(0),
    outputTokens: bigint('output_tokens', { mode: 'number' }).notNull().default(0),
    requests: integer('requests').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.month] })],
);
