import type { Currency } from '@magnetary/shared';
import { and, eq, gte, lte } from 'drizzle-orm';
import { mine, type Scope } from '../../scope';
import { accounts, transactions } from '../schema';

export type ExpenseRow = {
  id: string;
  accountId: string;
  categoryId: string | null;
  /** Positive, in the account's currency. */
  amountMinor: number;
  currency: Currency;
  date: string;
  note: string;
  billId: string | null;
  monthBillId: string | null;
};

/** The `expense` rows dated from `from` to `to` (YYYY-MM-DD, both included). Nothing else ever counts as spending. */
export async function expensesBetween(scope: Scope, from: string, to: string): Promise<ExpenseRow[]> {
  const rows = await scope.db
    .select({ row: transactions, currency: accounts.currency })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(
      and(
        mine(transactions, scope),
        eq(transactions.kind, 'expense'),
        gte(transactions.date, from),
        lte(transactions.date, to),
      ),
    );
  return rows.map(({ row, currency }) => ({
    id: row.id,
    accountId: row.accountId,
    categoryId: row.categoryId,
    amountMinor: Math.abs(row.amountMinor),
    currency,
    date: row.date,
    note: row.note,
    billId: row.billId,
    monthBillId: row.monthBillId,
  }));
}

export type IncomeRow = {
  id: string;
  accountId: string;
  categoryId: string | null;
  /** Positive, in the account's currency. */
  amountMinor: number;
  currency: Currency;
  date: string;
};

/** The `income` rows dated from `from` to `to` (YYYY-MM-DD, both included). Nothing else ever counts as income. */
export async function incomeBetween(scope: Scope, from: string, to: string): Promise<IncomeRow[]> {
  const rows = await scope.db
    .select({ row: transactions, currency: accounts.currency })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(
      and(
        mine(transactions, scope),
        eq(transactions.kind, 'income'),
        gte(transactions.date, from),
        lte(transactions.date, to),
      ),
    );
  return rows.map(({ row, currency }) => ({
    id: row.id,
    accountId: row.accountId,
    categoryId: row.categoryId,
    amountMinor: Math.abs(row.amountMinor),
    currency,
    date: row.date,
  }));
}

/** Every account's name by id, archived ones included. */
export async function accountNames(scope: Scope): Promise<Map<string, string>> {
  const rows = await scope.db
    .select({ id: accounts.id, name: accounts.name })
    .from(accounts)
    .where(mine(accounts, scope));
  return new Map(rows.map((row) => [row.id, row.name]));
}
