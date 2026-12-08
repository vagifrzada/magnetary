import { beforeEach, describe, expect, it } from 'vitest';
import { accounts, bills, categories, transactions } from '../src/db/schema';
import { resetDb, testDeps } from './helpers';

async function setup() {
  const { db } = await testDeps();
  await resetDb(db);
  const [category] = await db.insert(categories).values({ name: 'Food', kind: 'expense' }).returning();
  const [account] = await db
    .insert(accounts)
    .values({ name: 'Cash', type: 'cash', currency: 'USD', openingBalanceMinor: 0, openedOn: '2026-12-01' })
    .returning();
  return { db, category: category!, account: account! };
}

/** Drizzle wraps the driver error, so the constraint name sits in the cause. */
async function rejects(promise: Promise<unknown>, constraint: string): Promise<void> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e as { cause?: { code?: string; constraint?: string } },
  );
  expect(error?.cause?.code).toBe('23514');
  expect(error?.cause?.constraint).toBe(constraint);
}

describe('categories limit constraints', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    ctx = await setup();
  });

  it('accepts a category with a limit and its currency, or with neither', async () => {
    await ctx.db.insert(categories).values({ name: 'Rent', kind: 'expense', limitMinor: 50000, limitCurrency: 'AZN' });
    await ctx.db.insert(categories).values({ name: 'Fun', kind: 'expense' });
  });

  it('rejects a limit amount without a currency', async () => {
    await rejects(
      ctx.db.insert(categories).values({ name: 'A', kind: 'expense', limitMinor: 100 }),
      'categories_limit_pair',
    );
  });

  it('rejects a limit currency without an amount', async () => {
    await rejects(
      ctx.db.insert(categories).values({ name: 'A', kind: 'expense', limitCurrency: 'USD' }),
      'categories_limit_pair',
    );
  });

  it('rejects a limit currency other than USD or AZN', async () => {
    await rejects(
      ctx.db.insert(categories).values({ name: 'A', kind: 'expense', limitMinor: 100, limitCurrency: 'EUR' as 'USD' }),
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
    await rejects(
      ctx.db.insert(bills).values({ ...base(), cadence: 'yearly', dueMonth: 13 }),
      'bills_due_month_range',
    );
  });
});
