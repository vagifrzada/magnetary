import { beforeEach, describe, expect, it } from 'vitest';
import {
  accounts,
  bills,
  categories,
  goals,
  monthBills,
  tokenModes,
  transactions,
  walletTransfers,
  wallets,
} from '../src/db/schema';
import { createUser } from '../src/auth/users';
import { resetDb, TEST_EMAIL, testDeps } from './helpers';

async function setup() {
  const { db } = await testDeps();
  await resetDb(db);
  const { id: userId } = await createUser(db, { email: TEST_EMAIL, name: 'Owner', passwordHash: '', role: 'admin' });
  const [category] = await db.insert(categories).values({ userId, name: 'Food', kind: 'expense' }).returning();
  const [account] = await db
    .insert(accounts)
    .values({ userId, name: 'Cash', type: 'cash', currency: 'USD', openingBalanceMinor: 0, openedOn: '2026-12-01' })
    .returning();
  return { db, userId, category: category!, account: account! };
}

/** Drizzle wraps the driver error, so the constraint name sits in the cause. */
async function rejects(promise: Promise<unknown>, constraint: string, code = '23514'): Promise<void> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e as { cause?: { code?: string; constraint?: string } },
  );
  expect(error?.cause?.code).toBe(code);
  expect(error?.cause?.constraint).toBe(constraint);
}

describe('categories limit constraints', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    ctx = await setup();
  });

  it('accepts a category with a limit and its currency, or with neither', async () => {
    await ctx.db
      .insert(categories)
      .values({ userId: ctx.userId, name: 'Rent', kind: 'expense', limitMinor: 50000, limitCurrency: 'AZN' });
    await ctx.db.insert(categories).values({ userId: ctx.userId, name: 'Fun', kind: 'expense' });
  });

  it('rejects a limit amount without a currency', async () => {
    await rejects(
      ctx.db.insert(categories).values({ userId: ctx.userId, name: 'A', kind: 'expense', limitMinor: 100 }),
      'categories_limit_pair',
    );
  });

  it('rejects a limit currency without an amount', async () => {
    await rejects(
      ctx.db.insert(categories).values({ userId: ctx.userId, name: 'A', kind: 'expense', limitCurrency: 'USD' }),
      'categories_limit_pair',
    );
  });

  it('rejects a limit currency other than USD or AZN', async () => {
    await rejects(
      ctx.db
        .insert(categories)
        .values({ userId: ctx.userId, name: 'A', kind: 'expense', limitMinor: 100, limitCurrency: 'EUR' as 'USD' }),
      'categories_limit_currency',
    );
  });
});

describe('transactions original-amount constraint', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    ctx = await setup();
  });

  const base = () => ({
    userId: ctx.userId,
    accountId: ctx.account.id,
    categoryId: ctx.category.id,
    kind: 'expense' as const,
    amountMinor: -1000,
    date: '2026-12-08',
  });

  it('accepts a transaction with both original fields, or with neither', async () => {
    await ctx.db.insert(transactions).values({ ...base(), originalAmountMinor: -900, originalCurrency: 'EUR' });
    await ctx.db.insert(transactions).values(base());
  });

  it('rejects an original amount without a currency', async () => {
    await rejects(
      ctx.db.insert(transactions).values({ ...base(), originalAmountMinor: -900 }),
      'transactions_original_pair',
    );
  });

  it('rejects an original currency without an amount', async () => {
    await rejects(
      ctx.db.insert(transactions).values({ ...base(), originalCurrency: 'EUR' }),
      'transactions_original_pair',
    );
  });
});

describe('bills due-date constraints', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    ctx = await setup();
  });

  const base = () => ({
    userId: ctx.userId,
    name: 'Internet',
    amountMinor: 2500,
    currency: 'AZN' as const,
    categoryId: ctx.category.id,
    cadence: 'monthly' as const,
    dueDay: 15,
  });

  it('accepts a monthly bill without a month and a yearly bill with one', async () => {
    await ctx.db.insert(bills).values(base());
    await ctx.db.insert(bills).values({ ...base(), cadence: 'yearly', dueMonth: 12, dueDay: 31 });
  });

  it('rejects a yearly bill without a due month', async () => {
    await rejects(ctx.db.insert(bills).values({ ...base(), cadence: 'yearly' }), 'bills_yearly_month');
  });

  it('rejects a monthly bill with a due month', async () => {
    await rejects(ctx.db.insert(bills).values({ ...base(), dueMonth: 3 }), 'bills_yearly_month');
  });

  it('rejects a due day outside 1 to 31', async () => {
    await rejects(ctx.db.insert(bills).values({ ...base(), dueDay: 0 }), 'bills_due_day_range');
    await rejects(ctx.db.insert(bills).values({ ...base(), dueDay: 32 }), 'bills_due_day_range');
  });

  it('rejects a due month outside 1 to 12', async () => {
    await rejects(ctx.db.insert(bills).values({ ...base(), cadence: 'yearly', dueMonth: 13 }), 'bills_due_month_range');
  });
});

describe('month bill constraints', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    ctx = await setup();
  });

  const base = (overrides: Partial<typeof monthBills.$inferInsert> = {}) => ({
    userId: ctx.userId,
    month: '2026-12',
    name: 'Internet',
    amountMinor: 2500,
    currency: 'AZN' as const,
    categoryId: ctx.category.id,
    dueDate: '2026-12-15',
    ...overrides,
  });

  async function newBill(): Promise<string> {
    const [bill] = await ctx.db
      .insert(bills)
      .values({
        userId: ctx.userId,
        name: 'Internet',
        amountMinor: 2500,
        currency: 'AZN',
        categoryId: ctx.category.id,
        cadence: 'monthly',
        dueDay: 15,
      })
      .returning();
    return bill!.id;
  }

  it('accepts a row for a bill and a one-off row', async () => {
    await ctx.db.insert(monthBills).values(base({ billId: await newBill() }));
    await ctx.db.insert(monthBills).values([base(), base()]);
  });

  it('rejects a due date outside its month', async () => {
    await rejects(ctx.db.insert(monthBills).values(base({ dueDate: '2027-01-01' })), 'month_bills_due_in_month');
    await rejects(ctx.db.insert(monthBills).values(base({ dueDate: '2026-11-30' })), 'month_bills_due_in_month');
  });

  it('rejects an amount that is not positive', async () => {
    await rejects(ctx.db.insert(monthBills).values(base({ amountMinor: 0 })), 'month_bills_amount_positive');
  });

  it('rejects a dropped one-off', async () => {
    await rejects(ctx.db.insert(monthBills).values(base({ droppedAt: new Date() })), 'month_bills_dropped_from_bill');
    await ctx.db.insert(monthBills).values(base({ billId: await newBill(), droppedAt: new Date() }));
  });

  it('rejects a second row for the same bill and month', async () => {
    const billId = await newBill();
    await ctx.db.insert(monthBills).values(base({ billId }));
    await rejects(ctx.db.insert(monthBills).values(base({ billId })), 'month_bills_bill_month', '23505');
    await ctx.db.insert(monthBills).values(base({ billId, month: '2027-01', dueDate: '2027-01-15' }));
  });

  it('rejects a second payment for one row', async () => {
    const [row] = await ctx.db.insert(monthBills).values(base()).returning();
    const payment = () => ({
      userId: ctx.userId,
      accountId: ctx.account.id,
      categoryId: ctx.category.id,
      kind: 'expense' as const,
      amountMinor: -2500,
      date: '2026-12-15',
      monthBillId: row!.id,
    });
    await ctx.db.insert(transactions).values(payment());
    await rejects(ctx.db.insert(transactions).values(payment()), 'tx_month_bill', '23505');
  });
});

describe('wallet constraints', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    ctx = await setup();
    await ctx.db
      .insert(wallets)
      .values({ userId: ctx.userId, accountId: ctx.account.id, family: 'solana', address: 'addr' });
  });

  const transfer = (overrides: Partial<typeof walletTransfers.$inferInsert> = {}) => ({
    userId: ctx.userId,
    walletId: ctx.account.id,
    chain: 'solana' as const,
    txId: 'tx1',
    seq: '0',
    token: 'native',
    symbol: 'SOL',
    decimals: 9,
    direction: 'in' as const,
    amountRaw: '1000000000',
    at: new Date('2026-12-08T10:00:00Z'),
    ...overrides,
  });

  it('accepts a transfer that starts as pending', async () => {
    const [row] = await ctx.db.insert(walletTransfers).values(transfer()).returning();
    expect(row?.priceStatus).toBe('pending');
    expect(row?.usdMinor).toBeNull();
  });

  it('rejects a transfer direction other than in or out', async () => {
    await rejects(
      ctx.db.insert(walletTransfers).values(transfer({ direction: 'sideways' as 'in' })),
      'wallet_transfers_direction',
    );
  });

  it('rejects a transfer price status other than pending, priced or missing', async () => {
    await rejects(
      ctx.db.insert(walletTransfers).values(transfer({ priceStatus: 'guessed' as 'pending' })),
      'wallet_transfers_price_status',
    );
  });

  it('rejects the same transfer twice', async () => {
    await ctx.db.insert(walletTransfers).values(transfer());
    const error = await ctx.db
      .insert(walletTransfers)
      .values(transfer())
      .then(
        () => undefined,
        (e: unknown) => e as { cause?: { code?: string } },
      );
    expect(error?.cause?.code).toBe('23505');
    await ctx.db.insert(walletTransfers).values(transfer({ seq: '1' }));
  });

  it('rejects a second wallet with the same family and address', async () => {
    const [other] = await ctx.db
      .insert(accounts)
      .values({
        userId: ctx.userId,
        name: 'Other',
        type: 'cash',
        currency: 'USD',
        openingBalanceMinor: 0,
        openedOn: '2026-12-01',
      })
      .returning();
    const error = await ctx.db
      .insert(wallets)
      .values({ userId: ctx.userId, accountId: other!.id, family: 'solana', address: 'addr' })
      .then(
        () => undefined,
        (e: unknown) => e as { cause?: { code?: string } },
      );
    expect(error?.cause?.code).toBe('23505');
  });

  it('rejects a wallet family that is not solana or evm', async () => {
    const [other] = await ctx.db
      .insert(accounts)
      .values({
        userId: ctx.userId,
        name: 'Other',
        type: 'cash',
        currency: 'USD',
        openingBalanceMinor: 0,
        openedOn: '2026-12-01',
      })
      .returning();
    await rejects(
      ctx.db
        .insert(wallets)
        .values({ userId: ctx.userId, accountId: other!.id, family: 'bitcoin' as 'evm', address: 'x' }),
      'wallets_family',
    );
  });

  it('rejects a token mode of auto, since no row means auto', async () => {
    await ctx.db.insert(tokenModes).values({ userId: ctx.userId, chain: 'solana', token: 'native', mode: 'hidden' });
    await rejects(
      ctx.db
        .insert(tokenModes)
        .values({ userId: ctx.userId, chain: 'solana', token: 'mint', mode: 'auto' as 'hidden' }),
      'token_modes_mode',
    );
  });
});

describe('goals constraints', () => {
  let db: Awaited<ReturnType<typeof setup>>['db'];
  let base: { userId: string; kind: 'week'; period: string; title: string };
  beforeEach(async () => {
    const ctx = await setup();
    db = ctx.db;
    base = { userId: ctx.userId, kind: 'week', period: '2026-W50', title: 'Run' };
  });

  it('accepts a goal without a target and one with a target, a unit and progress', async () => {
    await db.insert(goals).values(base);
    await db.insert(goals).values({ ...base, targetHundredths: 250000, unit: '$', currentHundredths: 124050 });
  });

  it('rejects a kind other than week, month or year', async () => {
    await rejects(db.insert(goals).values({ ...base, kind: 'day' as 'week' }), 'goals_kind');
  });

  it('rejects a target of zero or less', async () => {
    await rejects(db.insert(goals).values({ ...base, targetHundredths: 0 }), 'goals_target_positive');
    await rejects(db.insert(goals).values({ ...base, targetHundredths: -1 }), 'goals_target_positive');
  });

  it('rejects negative progress', async () => {
    await rejects(db.insert(goals).values({ ...base, currentHundredths: -1 }), 'goals_current_not_negative');
  });

  it('rejects a unit without a target', async () => {
    await rejects(db.insert(goals).values({ ...base, unit: 'km' }), 'goals_unit_needs_target');
  });

  it('rejects a second copy of the same goal', async () => {
    const [original] = await db.insert(goals).values(base).returning();
    await db.insert(goals).values({ ...base, period: '2026-W51', movedFrom: original!.id });
    await rejects(
      db.insert(goals).values({ ...base, period: '2026-W52', movedFrom: original!.id }),
      'goals_moved_from_unique',
      '23505',
    );
  });
});
