import type { BillPaymentView } from '@magnetary/shared';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { mine, type Scope } from '../../scope';
import { accounts, transactions } from '../schema';

export type BillPayment = BillPaymentView;

/** The expense that paid each of the month rows, keyed by row id, in the paying account's currency. */
export async function monthBillPayments(
  scope: Scope,
  monthBillIds: readonly string[],
): Promise<Map<string, BillPayment>> {
  const payments = new Map<string, BillPayment>();
  if (monthBillIds.length === 0) return payments;
  const rows = await scope.db
    .select({ row: transactions, currency: accounts.currency })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(and(mine(transactions, scope), inArray(transactions.monthBillId, [...monthBillIds])));
  for (const { row, currency } of rows) {
    if (row.monthBillId === null) continue;
    payments.set(row.monthBillId, {
      transactionId: row.id,
      accountId: row.accountId,
      amountMinor: row.amountMinor,
      currency,
      date: row.date,
    });
  }
  return payments;
}

/** Every payment of one bill with the month it paid, newest month first, in the paying account's currency. */
export async function billPaymentHistory(scope: Scope, billId: string): Promise<(BillPayment & { month: string })[]> {
  const rows = await scope.db
    .select({ row: transactions, currency: accounts.currency })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(and(mine(transactions, scope), eq(transactions.billId, billId)))
    .orderBy(desc(transactions.billMonth));
  return rows.flatMap(({ row, currency }) =>
    row.billMonth === null
      ? []
      : [
          {
            transactionId: row.id,
            accountId: row.accountId,
            amountMinor: row.amountMinor,
            currency,
            date: row.date,
            month: row.billMonth,
          },
        ],
  );
}

/** Deletes the expense that paid a month row; true when there was one. */
export async function deleteMonthBillPayment(scope: Scope, monthBillId: string): Promise<boolean> {
  const deleted = await scope.db
    .delete(transactions)
    .where(and(mine(transactions, scope), eq(transactions.monthBillId, monthBillId)))
    .returning({ id: transactions.id });
  return deleted.length > 0;
}
