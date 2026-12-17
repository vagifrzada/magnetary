import { MANUAL_ACCOUNT_TYPES, type AccountView, type TransactionView } from '@magnetary/shared';
import { and, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import type { DbExecutor } from '../../../db/client';
import { HttpError } from '../../../errors';
import { mine, type Scope } from '../../scope';
import { accounts, transactions } from '../schema';
import { getUnrecordedId } from '../seed';

/** The database or an open transaction on it. */
export type { DbExecutor };

export type AccountRow = typeof accounts.$inferSelect;
export type TransactionRow = typeof transactions.$inferSelect;

const transactionSum = sql<number>`coalesce(sum(${transactions.amountMinor}), 0)::float8`;

/** A missing account is a 404. */
export async function getAccountOrThrow(scope: Scope, id: string): Promise<AccountRow> {
  const [row] = await scope.db
    .select()
    .from(accounts)
    .where(and(eq(accounts.id, id), mine(accounts, scope)));
  if (!row) throw new HttpError(404, 'not_found');
  return row;
}

/** Wallets are renamed, archived and read through /api/crypto/wallets; /api/money/accounts is for bank and cash only. */
export function requireManualAccount(account: AccountRow): AccountRow {
  if (account.type === 'wallet') throw new HttpError(400, 'not_a_manual_account', 'Pick a bank or cash account.');
  return account;
}

/**
 * Deletes an account row with every transaction on it; call it inside a transaction that has locked the row. A
 * transfer's other side stays on the other account as a correction in Unrecorded, so that account's balance does not
 * move. Bills and month rows that named the account keep no account (their foreign keys set null).
 */
export async function deleteAccountRow(scope: Scope, account: AccountRow): Promise<void> {
  const tx = scope.db;
  const groups = await tx
    .select({ id: transactions.transferGroupId })
    .from(transactions)
    .where(
      and(mine(transactions, scope), eq(transactions.accountId, account.id), isNotNull(transactions.transferGroupId)),
    );
  const groupIds = groups.flatMap((group) => (group.id ? [group.id] : []));
  if (groupIds.length > 0) {
    const unrecorded = await getUnrecordedId(scope);
    const others = await tx
      .select()
      .from(transactions)
      .where(
        and(
          mine(transactions, scope),
          inArray(transactions.transferGroupId, groupIds),
          ne(transactions.accountId, account.id),
        ),
      );
    for (const other of others) {
      await tx
        .update(transactions)
        .set({
          kind: 'correction',
          categoryId: unrecorded,
          transferGroupId: null,
          note: other.note || `Transfer ${other.amountMinor < 0 ? 'to' : 'from'} ${account.name}`,
        })
        .where(and(eq(transactions.id, other.id), mine(transactions, scope)));
    }
  }
  await tx.delete(transactions).where(and(eq(transactions.accountId, account.id), mine(transactions, scope)));
  await tx.delete(accounts).where(and(eq(accounts.id, account.id), mine(accounts, scope)));
}

/** The opening balance plus every signed transaction amount, in the account's minor units. */
export async function balanceOf(scope: Scope, accountId: string): Promise<number> {
  const account = await getAccountOrThrow(scope, accountId);
  const [sum] = await scope.db
    .select({ total: transactionSum })
    .from(transactions)
    .where(and(eq(transactions.accountId, accountId), mine(transactions, scope)));
  return account.openingBalanceMinor + (sum?.total ?? 0);
}

/** Every account's transaction total, keyed by account id; accounts without transactions are absent. */
export async function transactionTotals(scope: Scope): Promise<Map<string, number>> {
  const rows = await scope.db
    .select({ accountId: transactions.accountId, total: transactionSum })
    .from(transactions)
    .where(mine(transactions, scope))
    .groupBy(transactions.accountId);
  return new Map(rows.map((row) => [row.accountId, row.total]));
}

/**
 * Every non-archived bank and cash account with its current balance: opening balance plus its transactions. A wallet
 * is left out: it counts toward net worth only through its tokens (`cryptoUsdMinor`).
 */
export async function activeAccountViews(scope: Scope): Promise<AccountView[]> {
  const totals = await transactionTotals(scope);
  const rows = await scope.db
    .select()
    .from(accounts)
    .where(and(mine(accounts, scope), eq(accounts.archived, false), inArray(accounts.type, [...MANUAL_ACCOUNT_TYPES])));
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
    extraCategoryIds: row.extraCategoryIds,
    tagIds: row.tagIds,
    date: row.date,
    note: row.note,
    transferGroupId: row.transferGroupId,
    billId: row.billId,
    billMonth: row.billMonth,
  };
}
