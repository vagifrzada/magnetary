import {
  lastDayOfMonth,
  toMinor,
  type CryptoMoveCreate,
  type DisplayCurrency,
  type TransactionCreate,
  type TransactionPatch,
  type TransactionsQuery,
  type TransactionView,
  type TransferCreate,
} from '@board/shared';
import { and, desc, eq, gte, lte } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Db } from '../db/client';
import { accounts, categories, transactions } from '../db/schema';
import { HttpError } from '../errors';
import { loadRateBook } from '../fx/store';
import {
  getAccountOrThrow,
  toTransactionView,
  type AccountRow,
  type DbExecutor,
  type TransactionRow,
} from '../accounts/service';

/** A row ready to insert: `amountMinor` already carries the sign that matches the kind. */
export type NewTransaction = typeof transactions.$inferInsert;

/** An amount as the API takes it ('1500.00') becomes minor units; one too large to store is a 400. */
function amountToMinor(amount: string, field: string): number {
  try {
    return toMinor(amount);
  } catch {
    throw new HttpError(400, 'validation', [{ path: [field], message: 'That amount is too large.' }]);
  }
}

/** Expense, to_crypto and transfer-out are negative; income, from_crypto and transfer-in are positive. */
function signedAmount(kind: 'expense' | 'income' | 'to_crypto' | 'from_crypto', amount: string): number {
  const minor = amountToMinor(amount, 'amount');
  return kind === 'expense' || kind === 'to_crypto' ? -minor : minor;
}

async function requireCategoryOfKind(db: DbExecutor, categoryId: string | null | undefined, kind: 'expense' | 'income') {
  const [category] = categoryId ? await db.select().from(categories).where(eq(categories.id, categoryId)) : [];
  if (!category) throw new HttpError(400, 'unknown_category');
  if (category.kind !== kind) throw new HttpError(400, 'category_kind_mismatch');
}

/** The account must exist and accept new rows. */
async function requireOpenAccount(db: DbExecutor, accountId: string): Promise<AccountRow> {
  const account = await getAccountOrThrow(db, accountId);
  if (account.archived) throw new HttpError(409, 'account_archived');
  return account;
}

/**
 * Inserts one row and returns its view. Reusable inside a database transaction (bill payment does).
 * The account must exist and be active, and an expense or income needs a category of its own kind.
 * A row whose id already exists is a 409 `id_conflict`.
 */
export async function insertTransaction(db: DbExecutor, row: NewTransaction): Promise<TransactionView> {
  const account = await requireOpenAccount(db, row.accountId);
  if (row.kind === 'expense' || row.kind === 'income') await requireCategoryOfKind(db, row.categoryId, row.kind);
  const [inserted] = await db.insert(transactions).values(row).onConflictDoNothing({ target: transactions.id }).returning();
  if (!inserted) throw new HttpError(409, 'id_conflict');
  return toTransactionView(inserted, account.currency);
}

function sameContent(existing: TransactionRow, wanted: NewTransaction): boolean {
  return (
    existing.accountId === wanted.accountId &&
    existing.kind === wanted.kind &&
    existing.amountMinor === wanted.amountMinor &&
    existing.categoryId === (wanted.categoryId ?? null) &&
    existing.date === wanted.date &&
    existing.note === (wanted.note ?? '') &&
    existing.originalAmountMinor === (wanted.originalAmountMinor ?? null) &&
    existing.originalCurrency === (wanted.originalCurrency ?? null)
  );
}

/** What a repeated POST with a known id answers: the stored row if the body matches it, else 409. */
async function replay(db: Db, id: string, wanted: NewTransaction): Promise<TransactionView | null> {
  const [existing] = await db.select().from(transactions).where(eq(transactions.id, id));
  if (!existing) return null;
  if (!sameContent(existing, wanted)) throw new HttpError(409, 'id_conflict');
  return toTransactionView(existing, (await getAccountOrThrow(db, existing.accountId)).currency);
}

/** An expense or income. `created` is false when the same id was posted before with the same body. */
export async function createExpenseOrIncome(
  db: Db,
  input: TransactionCreate,
): Promise<{ view: TransactionView; created: boolean }> {
  const row: NewTransaction = {
    id: input.id,
    accountId: input.accountId,
    kind: input.kind,
    amountMinor: signedAmount(input.kind, input.amount),
    originalAmountMinor: input.originalAmount === undefined ? null : amountToMinor(input.originalAmount, 'originalAmount'),
    originalCurrency: input.originalCurrency ?? null,
    categoryId: input.categoryId,
    date: input.date,
    note: input.note ?? '',
  };
  if (input.id) {
    const repeated = await replay(db, input.id, row);
    if (repeated) return { view: repeated, created: false };
  }
  try {
    return { view: await insertTransaction(db, row), created: true };
  } catch (error) {
    // A twin request with the same id won the race between the check above and the insert.
    if (input.id && error instanceof HttpError && error.code === 'id_conflict') {
      const repeated = await replay(db, input.id, row);
      if (repeated) return { view: repeated, created: false };
    }
    throw error;
  }
}

/** Two rows that share a transfer group, written in one database transaction. */
export async function createTransfer(
  db: Db,
  input: TransferCreate,
): Promise<{ out: TransactionView; in: TransactionView }> {
  const amountOut = amountToMinor(input.amountOut, 'amountOut');
  const amountIn = amountToMinor(input.amountIn, 'amountIn');
  const transferGroupId = randomUUID();
  const note = input.note ?? '';
  return db.transaction(async (tx) => {
    const out = await insertTransaction(tx, {
      accountId: input.fromAccountId,
      kind: 'transfer',
      amountMinor: -amountOut,
      date: input.date,
      note,
      transferGroupId,
    });
    const incoming = await insertTransaction(tx, {
      accountId: input.toAccountId,
      kind: 'transfer',
      amountMinor: amountIn,
      date: input.date,
      note,
      transferGroupId,
    });
    return { out, in: incoming };
  });
}

export async function createCryptoMove(db: Db, input: CryptoMoveCreate): Promise<TransactionView> {
  return insertTransaction(db, {
    accountId: input.accountId,
    kind: input.direction,
    amountMinor: signedAmount(input.direction, input.amount),
    date: input.date,
    note: input.note ?? '',
  });
}

/** Rows newest first: by date, then by when they were entered. `currency` adds `displayMinor`. */
export async function listTransactions(db: Db, query: TransactionsQuery): Promise<TransactionView[]> {
  const month = query.month;
  const rows = await db
    .select({ row: transactions, currency: accounts.currency })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(
      and(
        month ? gte(transactions.date, `${month}-01`) : undefined,
        month ? lte(transactions.date, `${month}-${lastDayOfMonth(month)}`) : undefined,
        query.accountId ? eq(transactions.accountId, query.accountId) : undefined,
        query.categoryId ? eq(transactions.categoryId, query.categoryId) : undefined,
        query.kind ? eq(transactions.kind, query.kind) : undefined,
      ),
    )
    .orderBy(desc(transactions.date), desc(transactions.createdAt));
  const views = rows.map(({ row, currency }) => toTransactionView(row, currency));
  if (!query.currency) return views;
  const display: DisplayCurrency = query.currency;
  const rates = await loadRateBook(db);
  return views.map((view) => ({ ...view, displayMinor: rates.convert(view.amountMinor, view.currency, display, view.date) }));
}

/**
 * Edits an expense, income, correction or crypto move. The amount arrives positive and keeps the
 * row's sign: fixed by the kind for expense, income and crypto moves, and the existing sign for a
 * correction (the shared patch schema takes positive amounts only). Transfers cannot be edited.
 */
export async function patchTransaction(db: Db, id: string, patch: TransactionPatch): Promise<TransactionView> {
  const [existing] = await db.select().from(transactions).where(eq(transactions.id, id));
  if (!existing) throw new HttpError(404, 'not_found');
  if (existing.kind === 'transfer') throw new HttpError(400, 'edit_transfer');

  const changes: Partial<typeof transactions.$inferInsert> = {};
  if (patch.amount !== undefined) {
    const minor = amountToMinor(patch.amount, 'amount');
    const negative = existing.kind === 'correction' ? existing.amountMinor < 0 : existing.kind === 'expense' || existing.kind === 'to_crypto';
    changes.amountMinor = negative ? -minor : minor;
  }
  if (patch.categoryId !== undefined) {
    if (existing.kind !== 'expense' && existing.kind !== 'income') throw new HttpError(400, 'category_kind_mismatch');
    await requireCategoryOfKind(db, patch.categoryId, existing.kind);
    changes.categoryId = patch.categoryId;
  }
  if (patch.date !== undefined) changes.date = patch.date;
  if (patch.note !== undefined) changes.note = patch.note;
  if (patch.originalAmount !== undefined) {
    changes.originalAmountMinor = patch.originalAmount === null ? null : amountToMinor(patch.originalAmount, 'originalAmount');
    changes.originalCurrency = patch.originalCurrency ?? null;
  }

  const currency = (await getAccountOrThrow(db, existing.accountId)).currency;
  if (Object.keys(changes).length === 0) return toTransactionView(existing, currency);
  const [updated] = await db.update(transactions).set(changes).where(eq(transactions.id, id)).returning();
  return toTransactionView(updated!, currency);
}

/** Deletes a row; a transfer row takes the other side of its group with it. */
export async function deleteTransaction(db: Db, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(transactions).where(eq(transactions.id, id));
    if (!existing) throw new HttpError(404, 'not_found');
    await tx
      .delete(transactions)
      .where(existing.transferGroupId ? eq(transactions.transferGroupId, existing.transferGroupId) : eq(transactions.id, id));
  });
}
