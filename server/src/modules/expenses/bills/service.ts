import {
  activeFromOnCreate,
  activeFromOnSwitchOn,
  isActiveIn,
  occurrenceIn,
  type BillCreate,
  type BillDetailView,
  type BillPatch,
  type BillPay,
  type BillView,
  type ChecklistItem,
  type MonthSchedule,
} from '@board/shared';
import { asc, eq, isNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { Db } from '../../../db/client';
import { HttpError, isUniqueViolation } from '../../../errors';
import { amountToMinor } from '../../../money';
import {
  billPaymentHistory,
  billPayments,
  deleteBillPayment,
  insertTransaction,
  loadRateBook,
  requireCategoryOfKind,
  requireManualAccount,
  requireOpenAccount,
  type BillPayment,
  type DbExecutor,
} from '../../money/public';
import { bills } from '../schema';

type BillRow = typeof bills.$inferSelect;

/** The schedule a row's three columns stand for. */
export function toMonthSchedule(row: Pick<BillRow, 'cadence' | 'dueDay' | 'dueMonth'>): MonthSchedule {
  if (row.cadence === 'yearly' && row.dueMonth !== null)
    return { kind: 'yearly', month: row.dueMonth, day: row.dueDay };
  return { kind: 'monthly', day: row.dueDay };
}

/** The columns that store a schedule; the table's checks keep them consistent. */
export function scheduleColumns(
  schedule: MonthSchedule,
): Pick<typeof bills.$inferInsert, 'cadence' | 'dueDay' | 'dueMonth'> {
  return schedule.kind === 'yearly'
    ? { cadence: 'yearly', dueDay: schedule.day, dueMonth: schedule.month }
    : { cadence: 'monthly', dueDay: schedule.day, dueMonth: null };
}

const sameSchedule = (a: MonthSchedule, b: MonthSchedule): boolean =>
  a.kind === b.kind && a.day === b.day && (a.kind === 'monthly' || (b.kind === 'yearly' && a.month === b.month));

const later = (a: string, b: string): string => (a > b ? a : b);

export function toBillView(row: BillRow): BillView {
  return {
    id: row.id,
    name: row.name,
    amountMinor: row.amountMinor,
    currency: row.currency,
    categoryId: row.categoryId,
    accountId: row.accountId,
    schedule: toMonthSchedule(row),
    on: row.activeFrom !== null,
    activeFrom: row.activeFrom,
    archived: row.archivedAt !== null,
  };
}

async function getBillOrThrow(db: DbExecutor, id: string): Promise<BillRow> {
  const [row] = await db.select().from(bills).where(eq(bills.id, id));
  if (!row) throw new HttpError(404, 'not_found');
  return row;
}

/** Bills that are on first, then those that are off, each by name; archived ones only when `all`. */
export async function listBills(db: Db, all: boolean): Promise<BillView[]> {
  const rows = await db
    .select()
    .from(bills)
    .where(all ? undefined : isNull(bills.archivedAt))
    .orderBy(asc(sql`(${bills.activeFrom} is null)`), asc(bills.name), asc(bills.id));
  return rows.map(toBillView);
}

/** The bill with every month it was paid, newest month first. */
export async function getBill(db: Db, id: string): Promise<BillDetailView> {
  const row = await getBillOrThrow(db, id);
  return { ...toBillView(row), payments: await billPaymentHistory(db, id) };
}

/**
 * What a repeated create with a known id answers: the stored bill if the body matches it, else 409 `id_conflict`.
 * Null when the body has no id or nothing is stored under it.
 */
async function replayBill(db: Db, input: BillCreate): Promise<BillView | null> {
  if (!input.id) return null;
  const [row] = await db.select().from(bills).where(eq(bills.id, input.id));
  if (!row) return null;
  const same =
    row.name === input.name &&
    row.amountMinor === amountToMinor(input.amount, 'amount') &&
    row.currency === input.currency &&
    row.categoryId === input.categoryId &&
    row.accountId === (input.accountId ?? null) &&
    sameSchedule(toMonthSchedule(row), input.schedule);
  if (!same) throw new HttpError(409, 'id_conflict');
  return toBillView(row);
}

/** Starts this month. `created` is false when the same id was posted before with the same body. */
export async function createBill(
  db: Db,
  today: string,
  input: BillCreate,
): Promise<{ view: BillView; created: boolean }> {
  const repeated = await replayBill(db, input);
  if (repeated) return { view: repeated, created: false };
  await requireCategoryOfKind(db, input.categoryId, 'expense');
  if (input.accountId) requireManualAccount(await requireOpenAccount(db, input.accountId));
  const [row] = await db
    .insert(bills)
    .values({
      id: input.id,
      name: input.name,
      amountMinor: amountToMinor(input.amount, 'amount'),
      currency: input.currency,
      categoryId: input.categoryId,
      accountId: input.accountId ?? null,
      ...scheduleColumns(input.schedule),
      activeFrom: activeFromOnCreate('month', today),
    })
    .onConflictDoNothing({ target: bills.id })
    .returning();
  if (row) return { view: toBillView(row), created: true };
  // A twin request with the same id won the race between the check above and the insert.
  const twin = await replayBill(db, input);
  if (twin) return { view: twin, created: false };
  throw new HttpError(409, 'id_conflict');
}

/**
 * An archived bill takes no change but restoring. Switching on starts next month at the earliest, and a new schedule or
 * a restore moves a bill that is on to next month at the earliest, so a month already listed is not rewritten.
 */
export async function patchBill(db: Db, today: string, id: string, patch: BillPatch): Promise<BillView> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(bills).where(eq(bills.id, id)).for('update');
    if (!row) throw new HttpError(404, 'not_found');
    const archived = row.archivedAt !== null;
    if (archived && patch.archived !== false) throw new HttpError(409, 'bill_archived');
    if (patch.categoryId !== undefined) await requireCategoryOfKind(tx, patch.categoryId, 'expense');
    if (patch.accountId) requireManualAccount(await requireOpenAccount(tx, patch.accountId));

    const set: PgUpdateSetSource<typeof bills> = {};
    if (patch.name !== undefined) set.name = patch.name;
    if (patch.amount !== undefined) set.amountMinor = amountToMinor(patch.amount, 'amount');
    if (patch.currency !== undefined) set.currency = patch.currency;
    if (patch.categoryId !== undefined) set.categoryId = patch.categoryId;
    if (patch.accountId !== undefined) set.accountId = patch.accountId;
    if (patch.schedule !== undefined) Object.assign(set, scheduleColumns(patch.schedule));
    if (archived && patch.archived === false) set.archivedAt = null;
    if (!archived && patch.archived === true) set.archivedAt = sql`now()`;

    const nextMonth = activeFromOnSwitchOn('month', today);
    let activeFrom = row.activeFrom;
    if (patch.on === false) activeFrom = null;
    else if (patch.on === true && activeFrom === null) activeFrom = nextMonth;
    const rescheduled = patch.schedule !== undefined && !sameSchedule(patch.schedule, toMonthSchedule(row));
    if ((rescheduled || (archived && patch.archived === false)) && activeFrom !== null) {
      activeFrom = later(activeFrom, nextMonth);
    }
    if (activeFrom !== row.activeFrom) set.activeFrom = activeFrom;

    if (Object.keys(set).length === 0) return toBillView(row);
    const [updated] = await tx.update(bills).set(set).where(eq(bills.id, id)).returning();
    return toBillView(updated!);
  });
}

function toChecklistItem(bill: BillRow, dueDate: string, paid: BillPayment | null): ChecklistItem {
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

/**
 * The bills that fall due in `month` (YYYY-MM): not archived, on and started by then. By due date, each with its
 * payment if there is one.
 */
export async function checklistFor(db: DbExecutor, month: string): Promise<ChecklistItem[]> {
  const live = await db.select().from(bills).where(isNull(bills.archivedAt));
  const payments = await billPayments(db, month);
  const items: ChecklistItem[] = [];
  for (const bill of live) {
    if (!isActiveIn(bill.activeFrom, 'month', month)) continue;
    const dueDate = occurrenceIn(toMonthSchedule(bill), month);
    if (!dueDate) continue;
    items.push(toChecklistItem(bill, dueDate, payments.get(bill.id) ?? null));
  }
  return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name));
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
      const account = requireManualAccount(await requireOpenAccount(tx, body.accountId));
      const dueDate = occurrenceIn(toMonthSchedule(bill), body.month);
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
  if (!(await deleteBillPayment(db, id, month))) throw new HttpError(404, 'not_paid');
}
