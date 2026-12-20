import {
  byDueDateNameId,
  isActiveIn,
  monthOf,
  occurrenceIn,
  type BillPay,
  type MonthBillView,
  type MonthView,
  type OneOffBillCreate,
} from '@magnetary/shared';
import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import { HttpError, isUniqueViolation } from '../../../errors';
import { amountToMinor, optionalAmountToMinor } from '../../../money';
import {
  deleteMonthBillPayment,
  insertTransaction,
  loadRateBook,
  monthBillPayments,
  requireCategoryOfKind,
  requireManualAccount,
  requireOpenAccount,
  type BillPayment,
} from '../../money/public';
import { mine, type Scope } from '../../scope';
import { toMonthSchedule } from '../bills/schedule';
import { bills, monthBills, monthNotes } from '../schema';
import { ensureMonth } from './lists';

export type MonthBillRow = typeof monthBills.$inferSelect;

function toMonthBillView(row: MonthBillRow, paid: BillPayment | null): MonthBillView {
  return {
    id: row.id,
    billId: row.billId,
    name: row.name,
    amountMinor: row.amountMinor,
    currency: row.currency,
    categoryId: row.categoryId,
    accountId: row.accountId,
    dueDate: row.dueDate,
    paid,
    preview: false,
  };
}

/**
 * The bills of one month, as `GET /months/:month` answers it. Reading the current month stores its list; a future
 * month only previews the bills due then that have no row yet (a dropped row counts as one), and a past month shows
 * what was stored. By due date, name and id. `note` is '' when the month has none.
 */
export async function monthFor(scope: Scope, month: string, today: string): Promise<MonthView> {
  const { state, due } = await ensureMonth(scope, month, today, 'read');
  const rows = await scope.db
    .select()
    .from(monthBills)
    .where(and(mine(monthBills, scope), eq(monthBills.month, month)));
  const kept = rows.filter((row) => row.droppedAt === null);
  const payments = await monthBillPayments(
    scope,
    kept.map((row) => row.id),
  );
  const bills = kept.map((row) => toMonthBillView(row, payments.get(row.id) ?? null));
  if (state === 'future') {
    const listed = new Set(rows.map((row) => row.billId));
    for (const { templateItemId, schedule, name, amountMinor, currency, categoryId, accountId } of due) {
      if (listed.has(templateItemId)) continue;
      bills.push({
        id: `preview:${templateItemId}`,
        billId: templateItemId,
        name,
        amountMinor,
        currency,
        categoryId,
        accountId,
        dueDate: occurrenceIn(schedule, month)!,
        paid: null,
        preview: true,
      });
    }
  }
  const [note] = await scope.db
    .select({ body: monthNotes.body, updatedAt: monthNotes.updatedAt })
    .from(monthNotes)
    .where(and(mine(monthNotes, scope), eq(monthNotes.month, month)));
  return {
    month,
    state,
    bills: bills.sort(byDueDateNameId),
    note: note?.body ?? '',
    noteUpdatedAt: note?.updatedAt.toISOString() ?? null,
  };
}

/**
 * The month's stored row for a bill, storing the month's list first: this is how a preview is paid. 404 when the bill
 * is not on that month's list, or was dropped from it.
 */
export async function storedBillRow(scope: Scope, month: string, today: string, billId: string): Promise<MonthBillRow> {
  await ensureMonth(scope, month, today, 'act');
  const [row] = await scope.db
    .select()
    .from(monthBills)
    .where(
      and(
        mine(monthBills, scope),
        eq(monthBills.month, month),
        eq(monthBills.billId, billId),
        isNull(monthBills.droppedAt),
      ),
    );
  if (!row) throw new HttpError(404, 'not_found');
  return row;
}

/**
 * Pays a row with an expense on `body.accountId`. The date defaults to today, the day it is paid; only a row of a month
 * that has already ended keeps its due date, so a late payment still counts in the bill's own month. The amount defaults to the row's amount converted into the account currency on that date; `original*`
 * keeps the row's amount whenever the currencies differ.
 */
export async function payMonthBill(scope: Scope, id: string, body: BillPay, today: string): Promise<MonthBillView> {
  const rates = await loadRateBook(scope.db);
  try {
    return await scope.db.transaction(async (tx) => {
      const inTx = { ...scope, db: tx };
      // Locked, so a drop of the same row waits for this payment, or this one sees the drop and answers 404.
      const [row] = await tx
        .select()
        .from(monthBills)
        .where(and(eq(monthBills.id, id), mine(monthBills, scope), isNull(monthBills.droppedAt)))
        .for('update');
      if (!row) throw new HttpError(404, 'not_found');
      const account = requireManualAccount(await requireOpenAccount(inTx, body.accountId));
      const date = body.date ?? (monthOf(row.dueDate) < monthOf(today) ? row.dueDate : today);
      // A bill whose amount changes every month has none stored, so the payment must say it.
      if (body.amount === undefined && row.amountMinor === null) {
        throw new HttpError(400, 'amount_required');
      }
      const amountMinor =
        body.amount === undefined
          ? rates.convert(row.amountMinor!, row.currency, account.currency, date)
          : amountToMinor(body.amount, 'amount');
      const converted = account.currency !== row.currency && row.amountMinor !== null;
      const expense = await insertTransaction(inTx, {
        accountId: account.id,
        kind: 'expense',
        amountMinor: -amountMinor,
        originalAmountMinor: converted ? row.amountMinor : null,
        originalCurrency: converted ? row.currency : null,
        categoryId: row.categoryId,
        date,
        note: row.name,
        billId: row.billId,
        billMonth: row.month,
        monthBillId: row.id,
      });
      return toMonthBillView(row, {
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

/** Deletes the expense that paid a row. 404 `not_found` for an unknown row, `not_paid` for one with no payment. */
export async function unpayMonthBill(scope: Scope, id: string): Promise<void> {
  // A paid row never followed its bill's edits, so a row of a later month that is unpaid now catches up in the same
  // transaction. The row stays locked, so a bill edit waits for the unpay and then follows the unpaid row itself.
  await scope.db.transaction(async (tx) => {
    const inTx = { ...scope, db: tx };
    const [row] = await tx
      .select()
      .from(monthBills)
      .where(and(eq(monthBills.id, id), mine(monthBills, scope), isNull(monthBills.droppedAt)))
      .for('update');
    if (!row) throw new HttpError(404, 'not_found');
    if (!(await deleteMonthBillPayment(inTx, id))) throw new HttpError(404, 'not_paid');
    if (row.billId === null) return;
    const today = scope.clock.today();
    if (row.month <= monthOf(today)) return;
    const [bill] = await tx
      .select()
      .from(bills)
      .where(and(eq(bills.id, row.billId), mine(bills, scope)));
    if (bill) await followBillInLaterMonths(inTx, bill, today, id);
  });
}

/**
 * What a repeated create with a known id answers: the stored row if the body and month match it, else 409
 * `id_conflict`. Null when the body has no id or nothing is stored under it.
 */
async function replayOneOff(scope: Scope, month: string, input: OneOffBillCreate): Promise<MonthBillView | null> {
  if (!input.id) return null;
  const [row] = await scope.db
    .select()
    .from(monthBills)
    .where(and(eq(monthBills.id, input.id), mine(monthBills, scope)));
  if (!row) return null;
  const same =
    row.billId === null &&
    row.droppedAt === null &&
    row.month === month &&
    row.name === input.name &&
    row.amountMinor === optionalAmountToMinor(input.amount, 'amount') &&
    row.currency === input.currency &&
    row.categoryId === input.categoryId &&
    row.accountId === (input.accountId ?? null) &&
    row.dueDate === input.dueDate;
  if (!same) throw new HttpError(409, 'id_conflict');
  const payments = await monthBillPayments(scope, [row.id]);
  return toMonthBillView(row, payments.get(row.id) ?? null);
}

/**
 * Adds a bill that belongs to one month. 400 `not_in_month` unless the due date is in the month; the month's list is
 * stored first, even a future month's. `created` is false when the same id was posted before with the same body.
 */
export async function addOneOffBill(
  scope: Scope,
  month: string,
  today: string,
  input: OneOffBillCreate,
): Promise<{ view: MonthBillView; created: boolean }> {
  const repeated = await replayOneOff(scope, month, input);
  if (repeated) return { view: repeated, created: false };
  if (monthOf(input.dueDate) !== month) throw new HttpError(400, 'not_in_month');
  await requireCategoryOfKind(scope, input.categoryId, 'expense');
  if (input.accountId) requireManualAccount(await requireOpenAccount(scope, input.accountId));
  await ensureMonth(scope, month, today, 'act');
  const [row] = await scope.db
    .insert(monthBills)
    .values({
      id: input.id,
      userId: scope.userId,
      month,
      billId: null,
      name: input.name,
      amountMinor: optionalAmountToMinor(input.amount, 'amount'),
      currency: input.currency,
      categoryId: input.categoryId,
      accountId: input.accountId ?? null,
      dueDate: input.dueDate,
    })
    .onConflictDoNothing({ target: monthBills.id })
    .returning();
  if (row) return { view: toMonthBillView(row, null), created: true };
  // A twin request with the same id won the race between the check above and the insert.
  const twin = await replayOneOff(scope, month, input);
  if (twin) return { view: twin, created: false };
  throw new HttpError(409, 'id_conflict');
}

/**
 * Takes a row off its month: a one-off is deleted and a bill's row is marked dropped, so the bill never fills that
 * month again. 404 `not_found` for a missing or dropped row, 409 `bill_paid` for a paid one.
 */
export async function removeMonthBill(scope: Scope, id: string): Promise<void> {
  // The row is locked, so a payment of it either finished before the check below or waits and finds the drop.
  await scope.db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(monthBills)
      .where(and(eq(monthBills.id, id), mine(monthBills, scope), isNull(monthBills.droppedAt)))
      .for('update');
    if (!row) throw new HttpError(404, 'not_found');
    if ((await monthBillPayments({ ...scope, db: tx }, [id])).has(id)) throw new HttpError(409, 'bill_paid');
    if (row.billId === null) await tx.delete(monthBills).where(and(eq(monthBills.id, id), mine(monthBills, scope)));
    else
      await tx
        .update(monthBills)
        .set({ droppedAt: sql`now()` })
        .where(and(eq(monthBills.id, id), mine(monthBills, scope)));
  });
}

/**
 * Brings a bill's change to its rows in the months after the current one that were stored early (by a payment, a
 * removal or a one-off there), so such a month follows the bill as a preview would. A row the bill no longer fills
 * (switched off, archived, or a schedule that leaves the month) is deleted, and the month the bill now falls in gets it
 * when that month is stored; any other row takes the bill's name, amount, currency, category, account and due date.
 * Paid and dropped rows, and the rows of the current and past months, keep their copies. Run it in the transaction
 * that changed the bill (`onlyRowId` limits it to one row, as an unpay does): the rows are locked, so a payment of one either finished first or waits and pays the new copy.
 */
export async function followBillInLaterMonths(
  scope: Scope,
  bill: typeof bills.$inferSelect,
  today: string,
  onlyRowId?: string,
): Promise<void> {
  const tx = scope.db;
  const rows = await tx
    .select()
    .from(monthBills)
    .where(
      and(
        mine(monthBills, scope),
        eq(monthBills.billId, bill.id),
        gt(monthBills.month, monthOf(today)),
        isNull(monthBills.droppedAt),
        onlyRowId === undefined ? undefined : eq(monthBills.id, onlyRowId),
      ),
    )
    .orderBy(asc(monthBills.id))
    .for('update');
  const payments = await monthBillPayments(
    scope,
    rows.map((row) => row.id),
  );
  const schedule = toMonthSchedule(bill);
  for (const row of rows) {
    if (payments.has(row.id)) continue;
    const fills = bill.archivedAt === null && isActiveIn(bill.activeFrom, 'month', row.month);
    const dueDate = fills ? occurrenceIn(schedule, row.month) : null;
    if (dueDate === null) {
      await tx.delete(monthBills).where(and(eq(monthBills.id, row.id), mine(monthBills, scope)));
      continue;
    }
    const { name, amountMinor, currency, categoryId, accountId } = bill;
    await tx
      .update(monthBills)
      .set({ name, amountMinor, currency, categoryId, accountId, dueDate })
      .where(and(eq(monthBills.id, row.id), mine(monthBills, scope)));
  }
}

/**
 * An empty body deletes the note; otherwise it is inserted or replaced. Never touches the month's list. With
 * `baseUpdatedAt` (offline mode: the `updatedAt` the text was typed over, null for no note) the stored note must still
 * have that `updatedAt`, else 409 `note_conflict` with the stored note. Answers the note's new `updatedAt`, null when
 * the body was empty and the note is gone.
 */
export async function saveMonthNote(
  scope: Scope,
  month: string,
  body: string,
  baseUpdatedAt?: string | null,
): Promise<{ updatedAt: string | null }> {
  return scope.db.transaction(async (tx) => {
    const at = and(mine(monthNotes, scope), eq(monthNotes.month, month));
    if (baseUpdatedAt !== undefined) {
      const [stored] = await tx.select().from(monthNotes).where(at).for('update');
      const storedAt = stored?.updatedAt.getTime() ?? null;
      const baseAt = baseUpdatedAt === null ? null : new Date(baseUpdatedAt).getTime();
      if (storedAt !== baseAt) {
        throw new HttpError(409, 'note_conflict', {
          body: stored?.body ?? '',
          updatedAt: stored?.updatedAt.toISOString() ?? null,
        });
      }
    }
    if (body === '') {
      await tx.delete(monthNotes).where(at);
      return { updatedAt: null };
    }
    const [saved] = await tx
      .insert(monthNotes)
      .values({ userId: scope.userId, month, body })
      .onConflictDoUpdate({ target: [monthNotes.userId, monthNotes.month], set: { body, updatedAt: sql`now()` } })
      .returning({ updatedAt: monthNotes.updatedAt });
    return { updatedAt: saved!.updatedAt.toISOString() };
  });
}
