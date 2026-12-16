import {
  activeFromOnCreate,
  activeFromOnSwitchOn,
  monthOf,
  sameMonthSchedule,
  type BillCreate,
  type BillDetailView,
  type BillPatch,
  type BillView,
  type DisplayCurrency,
  type MonthSchedule,
} from '@magnetary/shared';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { HttpError } from '../../../errors';
import { optionalAmountToMinor } from '../../../money';
import {
  billPaymentHistory,
  loadRateBook,
  RatesMissingError,
  requireCategoryOfKind,
  requireManualAccount,
  requireOpenAccount,
} from '../../money/public';
import { mine, type Scope } from '../../scope';
import { ensureMonth } from '../months/lists';
import { followBillInLaterMonths } from '../months/service';
import { bills } from '../schema';
import { toMonthSchedule } from './schedule';

type BillRow = typeof bills.$inferSelect;

/** The columns that store a schedule; the table's checks keep them consistent. */
export function scheduleColumns(
  schedule: MonthSchedule,
): Pick<typeof bills.$inferInsert, 'cadence' | 'dueDay' | 'dueMonth'> {
  return schedule.kind === 'yearly'
    ? { cadence: 'yearly', dueDay: schedule.day, dueMonth: schedule.month }
    : { cadence: 'monthly', dueDay: schedule.day, dueMonth: null };
}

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

async function getBillOrThrow(scope: Scope, id: string): Promise<BillRow> {
  const [row] = await scope.db
    .select()
    .from(bills)
    .where(and(eq(bills.id, id), mine(bills, scope)));
  if (!row) throw new HttpError(404, 'not_found');
  return row;
}

/** Bills that are on first, then those that are off, each by name; archived ones only when `all`. */
export async function listBills(
  scope: Scope,
  all: boolean,
  display?: { currency: DisplayCurrency; today: string },
): Promise<BillView[]> {
  const rows = await scope.db
    .select()
    .from(bills)
    .where(and(mine(bills, scope), all ? undefined : isNull(bills.archivedAt)))
    .orderBy(asc(sql`(${bills.activeFrom} is null)`), asc(bills.name), asc(bills.id));
  const views = rows.map(toBillView);
  if (!display) return views;
  // Bills are what is still to pay, so they convert at today's rate. Without a rate the list still answers, unconverted.
  const rates = await loadRateBook(scope.db);
  return views.map((view) => {
    if (view.amountMinor === null) return view;
    try {
      return { ...view, displayMinor: rates.convert(view.amountMinor, view.currency, display.currency, display.today) };
    } catch (error) {
      if (error instanceof RatesMissingError) return view;
      throw error;
    }
  });
}

/** The bill with every month it was paid, newest month first. */
export async function getBill(scope: Scope, id: string): Promise<BillDetailView> {
  const row = await getBillOrThrow(scope, id);
  return { ...toBillView(row), payments: await billPaymentHistory(scope, id) };
}

/**
 * What a repeated create with a known id answers: the stored bill if the body matches it, else 409 `id_conflict`.
 * Null when the body has no id or nothing is stored under it.
 */
async function replayBill(scope: Scope, input: BillCreate): Promise<BillView | null> {
  if (!input.id) return null;
  const [row] = await scope.db
    .select()
    .from(bills)
    .where(and(eq(bills.id, input.id), mine(bills, scope)));
  if (!row) return null;
  const same =
    row.name === input.name &&
    row.amountMinor === optionalAmountToMinor(input.amount, 'amount') &&
    row.currency === input.currency &&
    row.categoryId === input.categoryId &&
    row.accountId === (input.accountId ?? null) &&
    sameMonthSchedule(toMonthSchedule(row), input.schedule);
  if (!same) throw new HttpError(409, 'id_conflict');
  return toBillView(row);
}

/**
 * Starts this month: the month's list is stored first, then again with the new bill in it, whatever its due day.
 * `created` is false when the same id was posted before with the same body.
 */
export async function createBill(
  scope: Scope,
  today: string,
  input: BillCreate,
): Promise<{ view: BillView; created: boolean }> {
  const repeated = await replayBill(scope, input);
  if (repeated) return { view: repeated, created: false };
  await requireCategoryOfKind(scope, input.categoryId, 'expense');
  if (input.accountId) requireManualAccount(await requireOpenAccount(scope, input.accountId));
  await ensureMonth(scope, monthOf(today), today, 'read');
  const [row] = await scope.db
    .insert(bills)
    .values({
      id: input.id,
      userId: scope.userId,
      name: input.name,
      amountMinor: optionalAmountToMinor(input.amount, 'amount'),
      currency: input.currency,
      categoryId: input.categoryId,
      accountId: input.accountId ?? null,
      ...scheduleColumns(input.schedule),
      activeFrom: activeFromOnCreate('month', today),
    })
    .onConflictDoNothing({ target: bills.id })
    .returning();
  if (row) {
    await ensureMonth(scope, monthOf(today), today, 'read');
    return { view: toBillView(row), created: true };
  }
  // A twin request with the same id won the race between the check above and the insert.
  const twin = await replayBill(scope, input);
  if (twin) return { view: twin, created: false };
  throw new HttpError(409, 'id_conflict');
}

/**
 * An archived bill takes no change but restoring. This month's list is stored before any change, so the change never
 * reaches it; the unpaid rows of later months stored early follow it (`followBillInLaterMonths`). Switching on starts
 * next month at the earliest, and a new schedule or a restore moves a bill that is on to next month at the earliest.
 */
export async function patchBill(scope: Scope, today: string, id: string, patch: BillPatch): Promise<BillView> {
  await ensureMonth(scope, monthOf(today), today, 'read');
  return scope.db.transaction(async (tx) => {
    const inTx = { ...scope, db: tx };
    // Not FOR UPDATE: a payment that holds one of the bill's month rows takes a key share lock on the bill for its
    // expense's foreign key, while this change waits for that row below.
    const [row] = await tx
      .select()
      .from(bills)
      .where(and(eq(bills.id, id), mine(bills, scope)))
      .for('no key update');
    if (!row) throw new HttpError(404, 'not_found');
    const archived = row.archivedAt !== null;
    if (archived && patch.archived !== false) throw new HttpError(409, 'bill_archived');
    if (patch.categoryId !== undefined) await requireCategoryOfKind(inTx, patch.categoryId, 'expense');
    if (patch.accountId) requireManualAccount(await requireOpenAccount(inTx, patch.accountId));

    const set: PgUpdateSetSource<typeof bills> = {};
    if (patch.name !== undefined) set.name = patch.name;
    if (patch.amount !== undefined) set.amountMinor = optionalAmountToMinor(patch.amount, 'amount');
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
    const rescheduled = patch.schedule !== undefined && !sameMonthSchedule(patch.schedule, toMonthSchedule(row));
    if ((rescheduled || (archived && patch.archived === false)) && activeFrom !== null) {
      activeFrom = later(activeFrom, nextMonth);
    }
    if (activeFrom !== row.activeFrom) set.activeFrom = activeFrom;

    if (Object.keys(set).length === 0) return toBillView(row);
    const [updated] = await tx
      .update(bills)
      .set(set)
      .where(and(eq(bills.id, id), mine(bills, scope)))
      .returning();
    await followBillInLaterMonths(inTx, updated!, today);
    return toBillView(updated!);
  });
}
