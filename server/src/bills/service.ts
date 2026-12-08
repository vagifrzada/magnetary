import {
  BillSchedule,
  type BillCreate,
  type BillPatch,
  type BillPay,
  type BillView,
  type ChecklistItem,
} from '@board/shared';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { DbExecutor } from '../accounts/service';
import type { Db } from '../db/client';
import { accounts, bills, transactions } from '../db/schema';
import { HttpError } from '../errors';
import { loadRateBook } from '../fx/store';
import { amountToMinor } from '../money';
import { insertTransaction, requireCategoryOfKind, requireOpenAccount } from '../transactions/service';
import { occurrence } from './occurrence';

type BillRow = typeof bills.$inferSelect;

export function toBillView(row: BillRow): BillView {
  return {
    id: row.id,
    name: row.name,
    amountMinor: row.amountMinor,
    currency: row.currency,
    categoryId: row.categoryId,
    accountId: row.accountId,
    cadence: row.cadence,
    dueDay: row.dueDay,
    dueMonth: row.dueMonth,
    active: row.active,
  };
}

async function getBillOrThrow(db: DbExecutor, id: string): Promise<BillRow> {
  const [row] = await db.select().from(bills).where(eq(bills.id, id));
  if (!row) throw new HttpError(404, 'not_found');
  return row;
}

/** Active bills first, then by name. */
export async function listBills(db: Db): Promise<BillView[]> {
  const rows = await db.select().from(bills).orderBy(desc(bills.active), asc(bills.name));
  return rows.map(toBillView);
}

export async function createBill(db: Db, input: BillCreate): Promise<BillView> {
  await requireCategoryOfKind(db, input.categoryId, 'expense');
  if (input.accountId) await requireOpenAccount(db, input.accountId);
  const [row] = await db
    .insert(bills)
    .values({
      name: input.name,
      amountMinor: amountToMinor(input.amount, 'amount'),
      currency: input.currency,
      categoryId: input.categoryId,
      accountId: input.accountId ?? null,
      cadence: input.cadence,
      dueDay: input.dueDay,
      dueMonth: input.dueMonth ?? null,
    })
    .returning();
  return toBillView(row!);
}

/** A patch that changes `cadence` or `dueMonth` alone is checked against the bill it lands on. */
export async function patchBill(db: Db, id: string, patch: BillPatch): Promise<BillView> {
  const bill = await getBillOrThrow(db, id);
  BillSchedule.parse({
    cadence: patch.cadence ?? bill.cadence,
    dueMonth: patch.dueMonth === undefined ? bill.dueMonth : patch.dueMonth,
  });
  if (patch.categoryId !== undefined) await requireCategoryOfKind(db, patch.categoryId, 'expense');
  if (patch.accountId) await requireOpenAccount(db, patch.accountId);

  const changes: Partial<typeof bills.$inferInsert> = {};
  if (patch.name !== undefined) changes.name = patch.name;
  if (patch.amount !== undefined) changes.amountMinor = amountToMinor(patch.amount, 'amount');
  if (patch.currency !== undefined) changes.currency = patch.currency;
  if (patch.categoryId !== undefined) changes.categoryId = patch.categoryId;
  if (patch.accountId !== undefined) changes.accountId = patch.accountId;
  if (patch.cadence !== undefined) changes.cadence = patch.cadence;
  if (patch.dueDay !== undefined) changes.dueDay = patch.dueDay;
  if (patch.dueMonth !== undefined) changes.dueMonth = patch.dueMonth;
  if (patch.active !== undefined) changes.active = patch.active;
  if (Object.keys(changes).length === 0) return toBillView(bill);
  const [row] = await db.update(bills).set(changes).where(eq(bills.id, id)).returning();
  return toBillView(row!);
}

type Payment = NonNullable<ChecklistItem['paid']>;

function toChecklistItem(bill: BillRow, dueDate: string, paid: Payment | null): ChecklistItem {
  return {
    billId: bill.id,
    name: bill.name,
    amountMinor: bill.amountMinor,
    currency: bill.currency,
    categoryId: bill.categoryId,
    accountId: bill.accountId,
    dueDate,
    paid,
  };
}

/** The active bills that fall due in `month` (YYYY-MM), by due date, each with its payment if there is one. */
export async function checklistFor(db: DbExecutor, month: string): Promise<ChecklistItem[]> {
  const rows = await db
    .select({ bill: bills, payment: transactions, currency: accounts.currency })
    .from(bills)
    .leftJoin(transactions, and(eq(transactions.billId, bills.id), eq(transactions.billMonth, month)))
    .leftJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(eq(bills.active, true));
  const items: ChecklistItem[] = [];
  for (const { bill, payment, currency } of rows) {
    const dueDate = occurrence(bill, month);
    if (!dueDate) continue;
    const paid =
      payment && currency
        ? { transactionId: payment.id, accountId: payment.accountId, amountMinor: payment.amountMinor, currency, date: payment.date }
        : null;
    items.push(toChecklistItem(bill, dueDate, paid));
  }
  return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name));
}

/** Postgres reports a unique index violation as SQLSTATE 23505; Drizzle wraps it in `cause`. */
function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return (e?.cause?.code ?? e?.code) === '23505';
}

/**
 * Pays `body.month` of a bill with an expense on `body.accountId`. The date defaults to the due date,
 * or today when the due date is still ahead. The amount defaults to the bill amount converted into the
 * account currency on that date; `original*` keeps the bill amount whenever the currencies differ.
 */
export async function payBill(db: Db, id: string, body: BillPay, today: string): Promise<ChecklistItem> {
  const rates = await loadRateBook(db);
  try {
    return await db.transaction(async (tx) => {
      const bill = await getBillOrThrow(tx, id);
      const account = await requireOpenAccount(tx, body.accountId);
      const dueDate = occurrence(bill, body.month);
      if (!dueDate) throw new HttpError(400, 'not_due_this_month');
      const date = body.date ?? (dueDate < today ? dueDate : today);
      const amountMinor =
        body.amount === undefined
          ? rates.convert(bill.amountMinor, bill.currency, account.currency, date)
          : amountToMinor(body.amount, 'amount');
      const converted = account.currency !== bill.currency;
      const expense = await insertTransaction(tx, {
        accountId: account.id,
        kind: 'expense',
        amountMinor: -amountMinor,
        originalAmountMinor: converted ? bill.amountMinor : null,
        originalCurrency: converted ? bill.currency : null,
        categoryId: bill.categoryId,
        date,
        note: bill.name,
        billId: bill.id,
        billMonth: body.month,
      });
      return toChecklistItem(bill, dueDate, {
        transactionId: expense.id,
        accountId: expense.accountId,
        amountMinor: expense.amountMinor,
        currency: expense.currency,
        date: expense.date,
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'already_paid');
    throw error;
  }
}

/** Deletes the expense that paid `month` of a bill. */
export async function unpayBill(db: Db, id: string, month: string): Promise<void> {
  await getBillOrThrow(db, id);
  const deleted = await db
    .delete(transactions)
    .where(and(eq(transactions.billId, id), eq(transactions.billMonth, month)))
    .returning({ id: transactions.id });
  if (deleted.length === 0) throw new HttpError(404, 'not_paid');
}
