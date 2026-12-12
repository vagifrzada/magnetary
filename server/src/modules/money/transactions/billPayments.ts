import type { BillPaymentView } from '@magnetary/shared';
import { desc, eq, inArray } from 'drizzle-orm';
import type { DbExecutor } from '../accounts/service';
import { accounts, transactions } from '../schema';

export type BillPayment = BillPaymentView;

/** The expense that paid each of the month rows, keyed by row id, in the paying account's currency. */
export async function monthBillPayments(
  db: DbExecutor,
  monthBillIds: readonly string[],
): Promise<Map<string, BillPayment>> {
  const payments = new Map<string, BillPayment>();
  if (monthBillIds.length === 0) return payments;
  const rows = await db
    .select({ row: transactions, currency: accounts.currency })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(inArray(transactions.monthBillId, [...monthBillIds]));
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
export async function billPaymentHistory(db: DbExecutor, billId: string): Promise<(BillPayment & { month: string })[]> {
  const rows = await db
    .select({ row: transactions, currency: accounts.currency })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(eq(transactions.billId, billId))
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
export async function deleteMonthBillPayment(db: DbExecutor, monthBillId: string): Promise<boolean> {
  const deleted = await db
    .delete(transactions)
    .where(eq(transactions.monthBillId, monthBillId))
    .returning({ id: transactions.id });
  return deleted.length > 0;
}
