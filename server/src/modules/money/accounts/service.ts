import { MANUAL_ACCOUNT_TYPES, type AccountView, type TransactionView } from '@magnetary/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../../db/client';
import { HttpError } from '../../../errors';
import { accounts, transactions } from '../schema';

/** The database or an open transaction on it. */
export type DbExecutor = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

export type AccountRow = typeof accounts.$inferSelect;
export type TransactionRow = typeof transactions.$inferSelect;

const transactionSum = sql<number>`coalesce(sum(${transactions.amountMinor}), 0)::float8`;

/** A missing account is a 404. */
export async function getAccountOrThrow(db: DbExecutor, id: string): Promise<AccountRow> {
  const [row] = await db.select().from(accounts).where(eq(accounts.id, id));
  if (!row) throw new HttpError(404, 'not_found');
  return row;
}

/** Wallets are renamed, archived and read through /api/crypto/wallets; /api/money/accounts is for bank and cash only. */
export function requireManualAccount(account: AccountRow): AccountRow {
  if (account.type === 'wallet') throw new HttpError(400, 'not_a_manual_account', 'Pick a bank or cash account.');
  return account;
}

/** The opening balance plus every signed transaction amount, in the account's minor units. */
export async function balanceOf(db: DbExecutor, accountId: string): Promise<number> {
  const account = await getAccountOrThrow(db, accountId);
  const [sum] = await db
    .select({ total: transactionSum })
    .from(transactions)
    .where(eq(transactions.accountId, accountId));
  return account.openingBalanceMinor + (sum?.total ?? 0);
}

/** Every account's transaction total, keyed by account id; accounts without transactions are absent. */
export async function transactionTotals(db: DbExecutor): Promise<Map<string, number>> {
  const rows = await db
    .select({ accountId: transactions.accountId, total: transactionSum })
    .from(transactions)
    .groupBy(transactions.accountId);
  return new Map(rows.map((row) => [row.accountId, row.total]));
}

/**
 * Every non-archived bank and cash account with its current balance: opening balance plus its transactions. A wallet
 * is left out: it counts toward net worth only through its tokens (`cryptoUsdMinor`).
 */
export async function activeAccountViews(db: Db): Promise<AccountView[]> {
  const totals = await transactionTotals(db);
  const rows = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.archived, false), inArray(accounts.type, [...MANUAL_ACCOUNT_TYPES])));
  return rows.map((row) => toAccountView(row, row.openingBalanceMinor + (totals.get(row.id) ?? 0)));
}

export function toAccountView(row: AccountRow, balanceMinor: number): AccountView {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    currency: row.currency,
    balanceMinor,
    archived: row.archived,
  };
}

/** A transaction as the API returns it; `currency` is the owning account's currency. */
export function toTransactionView(row: TransactionRow, currency: AccountRow['currency']): TransactionView {
  return {
    id: row.id,
    accountId: row.accountId,
    kind: row.kind,
    amountMinor: row.amountMinor,
    currency,
    originalAmountMinor: row.originalAmountMinor,
    originalCurrency: row.originalCurrency,
    categoryId: row.categoryId,
    date: row.date,
    note: row.note,
    transferGroupId: row.transferGroupId,
    billId: row.billId,
    billMonth: row.billMonth,
  };
}
