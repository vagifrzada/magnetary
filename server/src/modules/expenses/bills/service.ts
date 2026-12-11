import {
  activeFromOnCreate,
  activeFromOnSwitchOn,
  monthOf,
  type BillCreate,
  type BillDetailView,
  type BillPatch,
  type BillView,
  type MonthSchedule,
} from '@board/shared';
import { asc, eq, isNull, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { Db } from '../../../db/client';
import { HttpError } from '../../../errors';
import { amountToMinor } from '../../../money';
import {
  billPaymentHistory,
  requireCategoryOfKind,
  requireManualAccount,
  requireOpenAccount,
  type DbExecutor,
} from '../../money/public';
import { ensureMonth } from '../months/lists';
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

/**
 * Starts this month: the month's list is stored first, then again with the new bill in it, whatever its due day.
 * `created` is false when the same id was posted before with the same body.
 */
export async function createBill(
  db: Db,
  today: string,
  input: BillCreate,
): Promise<{ view: BillView; created: boolean }> {
  const repeated = await replayBill(db, input);
  if (repeated) return { view: repeated, created: false };
  await requireCategoryOfKind(db, input.categoryId, 'expense');
  if (input.accountId) requireManualAccount(await requireOpenAccount(db, input.accountId));
  await ensureMonth(db, monthOf(today), today, 'read');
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
  if (row) {
    await ensureMonth(db, monthOf(today), today, 'read');
    return { view: toBillView(row), created: true };
  }
  // A twin request with the same id won the race between the check above and the insert.
  const twin = await replayBill(db, input);
  if (twin) return { view: twin, created: false };
  throw new HttpError(409, 'id_conflict');
}

/**
 * An archived bill takes no change but restoring. This month's list is stored before any change, so the change never
 * reaches it. Switching on starts next month at the earliest, and a new schedule or a restore moves a bill that is on
 * to next month at the earliest.
 */
export async function patchBill(db: Db, today: string, id: string, patch: BillPatch): Promise<BillView> {
  await ensureMonth(db, monthOf(today), today, 'read');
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
