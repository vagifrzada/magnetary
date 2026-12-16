import { type Currency, occurrenceIn } from '@magnetary/shared';
import { and, asc, isNull } from 'drizzle-orm';
import {
  type EnsureMode,
  type EnsureResult,
  ensurePeriod,
  type ListCandidate,
  type PeriodListStore,
} from '../../../lists/ensure';
import { mine, type Scope } from '../../scope';
import { toMonthSchedule } from '../bills/schedule';
import { bills, monthBills } from '../schema';

/** `templateItemId` is the bill's id and `activeFrom` the bill's. */
export type BillCandidate = ListCandidate & {
  name: string;
  amountMinor: number | null;
  currency: Currency;
  categoryId: string;
  accountId: string | null;
};

/**
 * The month lists' store for the list toolkit. Candidates are the bills not archived, by name then id. Each missing row
 * copies the bill's fields (for the scope's user) and is stored in one statement: the unique (bill_id, month) index decides which of several
 * concurrent callers stores a row.
 */
export function billsStore(scope: Scope): PeriodListStore<BillCandidate> {
  return {
    kind: 'month',
    async candidates() {
      const rows = await scope.db
        .select()
        .from(bills)
        .where(and(mine(bills, scope), isNull(bills.archivedAt)))
        .orderBy(asc(bills.name), asc(bills.id));
      return rows.map((row) => ({
        templateItemId: row.id,
        schedule: toMonthSchedule(row),
        activeFrom: row.activeFrom,
        name: row.name,
        amountMinor: row.amountMinor,
        currency: row.currency,
        categoryId: row.categoryId,
        accountId: row.accountId,
      }));
    },
    async insertMissing(month, due) {
      const stored = await scope.db
        .insert(monthBills)
        .values(
          due.map(({ templateItemId, schedule, activeFrom: _activeFrom, ...copied }) => ({
            ...copied,
            userId: scope.userId,
            month,
            billId: templateItemId,
            dueDate: occurrenceIn(schedule, month)!,
          })),
        )
        .onConflictDoNothing({ target: [monthBills.billId, monthBills.month] })
        .returning({ id: monthBills.id });
      return stored.length;
    },
  };
}

/** Stores the month's missing rows when the month is the current one (or, when acting, a future one). */
export function ensureMonth(
  scope: Scope,
  month: string,
  today: string,
  mode: EnsureMode,
): Promise<EnsureResult<BillCandidate>> {
  return ensurePeriod(billsStore(scope), month, today, mode);
}
