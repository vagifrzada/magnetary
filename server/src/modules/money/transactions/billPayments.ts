import type { BillPaymentView } from '@board/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { DbExecutor } from '../accounts/service';
import { accounts, transactions } from '../schema';

export type BillPayment = BillPaymentView;

/** The expense that paid each bill in `month` (YYYY-MM), keyed by bill id, in the paying account's currency. */
export async function billPayments(db: DbExecutor, month: string): Promise<Map<string, BillPayment>> {
  const rows = await db
    .select({ row: transactions, currency: accounts.currency })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(eq(transactions.billMonth, month));
  const payments = new Map<string, BillPayment>();
  for (const { row, currency } of rows) {
    if (row.billId === null) continue;
    payments.set(row.billId, {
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

/** Deletes the expense that paid `month` of a bill; true when there was one. */
export async function deleteBillPayment(db: DbExecutor, billId: string, month: string): Promise<boolean> {
  const deleted = await db
    .delete(transactions)
    .where(and(eq(transactions.billId, billId), eq(transactions.billMonth, month)))
    .returning({ id: transactions.id });
  return deleted.length > 0;
}
