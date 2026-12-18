import {
  categoryFits,
  lastDayOfMonth,
  type CryptoMoveCreate,
  type DisplayCurrency,
  type TransactionCreate,
  type TransactionPatch,
  type TransactionsQuery,
  type TransactionView,
  type TransferCreate,
} from '@magnetary/shared';
import { and, arrayContains, desc, eq, gte, inArray, lte, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { HttpError } from '../../../errors';
import { amountToMinor } from '../../../money';
import { mine, type Scope } from '../../scope';
import { getAccountOrThrow, toTransactionView, type AccountRow, type TransactionRow } from '../accounts/service';
import { loadRateBook } from '../fx/store';
import { accounts, categories, tags, transactions } from '../schema';

/** A row ready to insert (its `userId` comes from the scope): `amountMinor` already carries the sign that matches the kind. */
export type NewTransaction = Omit<typeof transactions.$inferInsert, 'userId'>;

/** Expense, to_crypto and transfer-out are negative; income, from_crypto and transfer-in are positive. */
function signedAmount(kind: 'expense' | 'income' | 'to_crypto' | 'from_crypto', amount: string): number {
  const minor = amountToMinor(amount, 'amount');
  return kind === 'expense' || kind === 'to_crypto' ? -minor : minor;
}

export async function requireCategoryOfKind(
  scope: Scope,
  categoryId: string | null | undefined,
  kind: 'expense' | 'income',
) {
  const [category] = categoryId
    ? await scope.db
        .select()
        .from(categories)
        .where(and(eq(categories.id, categoryId), mine(categories, scope)))
    : [];
  if (!category) throw new HttpError(400, 'unknown_category');
  if (!categoryFits(category.kind, kind)) throw new HttpError(400, 'category_kind_mismatch');
}

/** The extra categories as stored: no repeats, never the main category, in the order given. */
export function cleanExtraCategories(
  ids: readonly string[] | undefined,
  categoryId: string | null | undefined,
): string[] {
  return [...new Set(ids ?? [])].filter((id) => id !== categoryId);
}

/** Every extra category must be one of the user's categories, of the row's kind; another user's reads as unknown. */
async function requireExtraCategoriesOfKind(scope: Scope, ids: string[], kind: 'expense' | 'income') {
  if (ids.length === 0) return;
  const found = await scope.db
    .select({ id: categories.id, kind: categories.kind })
    .from(categories)
    .where(and(inArray(categories.id, ids), mine(categories, scope)));
  if (found.length !== ids.length) throw new HttpError(400, 'unknown_category');
  if (found.some((category) => !categoryFits(category.kind, kind))) throw new HttpError(400, 'category_kind_mismatch');
}

/** The tags as stored: no repeats, in the order given. */
export function cleanTags(ids: readonly string[] | undefined): string[] {
  return [...new Set(ids ?? [])];
}

/** Every tag must be one of the user's tags; another user's reads as unknown. */
async function requireTags(scope: Scope, ids: string[]) {
  if (ids.length === 0) return;
  const found = await scope.db
    .select({ id: tags.id })
    .from(tags)
    .where(and(inArray(tags.id, ids), mine(tags, scope)));
  if (found.length !== ids.length) throw new HttpError(400, 'unknown_tag');
}

/** The account must exist and accept new rows. */
export async function requireOpenAccount(scope: Scope, accountId: string): Promise<AccountRow> {
  const account = await getAccountOrThrow(scope, accountId);
  if (account.archived) throw new HttpError(409, 'account_archived');
  return account;
}

/**
 * Inserts one row and returns its view. Reusable inside a database transaction (bill payment does).
 * The account must exist and be active, and an expense or income needs a category of its own kind. A wallet takes
 * income only.
 * A row whose id already exists (for any user) is a 409 `id_conflict`.
 */
export async function insertTransaction(scope: Scope, row: NewTransaction): Promise<TransactionView> {
  const account = await requireOpenAccount(scope, row.accountId);
  if (account.type === 'wallet' && row.kind !== 'income') {
    throw row.kind === 'expense'
      ? new HttpError(400, 'wallet_income_only', 'Only income can be recorded against a wallet.')
      : new HttpError(400, 'not_a_manual_account', 'Pick a bank or cash account.');
  }
  if (row.kind === 'expense' || row.kind === 'income') {
    await requireCategoryOfKind(scope, row.categoryId, row.kind);
    await requireExtraCategoriesOfKind(scope, row.extraCategoryIds ?? [], row.kind);
    await requireTags(scope, row.tagIds ?? []);
  } else if ((row.extraCategoryIds ?? []).length > 0) {
    throw new HttpError(400, 'category_kind_mismatch');
  } else if ((row.tagIds ?? []).length > 0) {
    throw new HttpError(400, 'tags_not_allowed');
  }
  const [inserted] = await scope.db
    .insert(transactions)
    .values({ ...row, userId: scope.userId })
    .onConflictDoNothing({ target: transactions.id })
    .returning();
  if (!inserted) throw new HttpError(409, 'id_conflict');
  return toTransactionView(inserted, account.currency);
}

/** Extra categories and tags are sets: their order is not part of the content. */
function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

function sameContent(existing: TransactionRow, wanted: NewTransaction): boolean {
  return (
    existing.accountId === wanted.accountId &&
    existing.kind === wanted.kind &&
    existing.amountMinor === wanted.amountMinor &&
    existing.categoryId === (wanted.categoryId ?? null) &&
    sameSet(existing.extraCategoryIds, wanted.extraCategoryIds ?? []) &&
    sameSet(existing.tagIds, wanted.tagIds ?? []) &&
    existing.date === wanted.date &&
    existing.note === (wanted.note ?? '') &&
    existing.originalAmountMinor === (wanted.originalAmountMinor ?? null) &&
    existing.originalCurrency === (wanted.originalCurrency ?? null)
  );
}

/** What a repeated POST with a known id answers: the stored row if the body matches it, else 409. */
async function replay(scope: Scope, id: string, wanted: NewTransaction): Promise<TransactionView | null> {
  const [existing] = await scope.db
    .select()
    .from(transactions)
    .where(and(eq(transactions.id, id), mine(transactions, scope)));
  if (!existing) return null;
  if (!sameContent(existing, wanted)) throw new HttpError(409, 'id_conflict');
  return toTransactionView(existing, (await getAccountOrThrow(scope, existing.accountId)).currency);
}

/**
 * Inserts `row`. When it carries an id that was posted before, answers with the stored row (`created` false)
 * if the content matches, and 409 `id_conflict` if it does not.
 */
async function insertOnce(scope: Scope, row: NewTransaction): Promise<{ view: TransactionView; created: boolean }> {
  const { id } = row;
  if (id) {
    const repeated = await replay(scope, id, row);
    if (repeated) return { view: repeated, created: false };
  }
  try {
    return { view: await insertTransaction(scope, row), created: true };
  } catch (error) {
    // A twin request with the same id won the race between the check above and the insert.
    if (id && error instanceof HttpError && error.code === 'id_conflict') {
      const repeated = await replay(scope, id, row);
      if (repeated) return { view: repeated, created: false };
    }
    throw error;
  }
}

/** An expense or income. `created` is false when the same id was posted before with the same body. */
export async function createExpenseOrIncome(
  scope: Scope,
  input: TransactionCreate,
): Promise<{ view: TransactionView; created: boolean }> {
  return insertOnce(scope, {
    id: input.id,
    accountId: input.accountId,
    kind: input.kind,
    amountMinor: signedAmount(input.kind, input.amount),
    originalAmountMinor:
      input.originalAmount === undefined ? null : amountToMinor(input.originalAmount, 'originalAmount'),
    originalCurrency: input.originalCurrency ?? null,
    categoryId: input.categoryId,
    extraCategoryIds: cleanExtraCategories(input.extraCategoryIds, input.categoryId),
    tagIds: cleanTags(input.tagIds),
    date: input.date,
    note: input.note ?? '',
  });
}

type TransferPair = { out: TransactionView; in: TransactionView };

/** What a repeated transfer POST answers: the stored pair if the body matches it, else 409. */
async function replayTransfer(
  scope: Scope,
  groupId: string,
  wanted: [NewTransaction, NewTransaction],
): Promise<TransferPair | null> {
  const rows = await scope.db.select().from(transactions).where(eq(transactions.transferGroupId, groupId));
  if (rows.length === 0) return null;
  // A group id another user already took is not ours to answer with.
  if (rows.some((row) => row.userId !== scope.userId)) throw new HttpError(409, 'id_conflict');
  const out = rows.find((row) => row.amountMinor < 0);
  const incoming = rows.find((row) => row.amountMinor > 0);
  if (rows.length !== 2 || !out || !incoming || !sameContent(out, wanted[0]) || !sameContent(incoming, wanted[1])) {
    throw new HttpError(409, 'id_conflict');
  }
  return {
    out: toTransactionView(out, (await getAccountOrThrow(scope, out.accountId)).currency),
    in: toTransactionView(incoming, (await getAccountOrThrow(scope, incoming.accountId)).currency),
  };
}

/**
 * Two rows that share a transfer group, written in one database transaction. The client `id` is the group id:
 * posting the same id and body again answers with the stored pair (`created` false).
 */
export async function createTransfer(
  scope: Scope,
  input: TransferCreate,
): Promise<{ view: TransferPair; created: boolean }> {
  const transferGroupId = input.id ?? randomUUID();
  const note = input.note ?? '';
  const outRow: NewTransaction = {
    accountId: input.fromAccountId,
    kind: 'transfer',
    amountMinor: -amountToMinor(input.amountOut, 'amountOut'),
    date: input.date,
    note,
    transferGroupId,
  };
  const inRow: NewTransaction = {
    accountId: input.toAccountId,
    kind: 'transfer',
    amountMinor: amountToMinor(input.amountIn, 'amountIn'),
    date: input.date,
    note,
    transferGroupId,
  };
  return scope.db.transaction(async (tx) => {
    const inTx = { ...scope, db: tx };
    if (input.id) {
      // Twin requests with the same id queue here, so the second one finds the first one's rows.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.id}))`);
      const repeated = await replayTransfer(inTx, input.id, [outRow, inRow]);
      if (repeated) return { view: repeated, created: false };
    }
    const out = await insertTransaction(inTx, outRow);
    const incoming = await insertTransaction(inTx, inRow);
    return { view: { out, in: incoming }, created: true };
  });
}

/** A move to or from crypto. `created` is false when the same id was posted before with the same body. */
export async function createCryptoMove(
  scope: Scope,
  input: CryptoMoveCreate,
): Promise<{ view: TransactionView; created: boolean }> {
  return insertOnce(scope, {
    id: input.id,
    accountId: input.accountId,
    kind: input.direction,
    amountMinor: signedAmount(input.direction, input.amount),
    date: input.date,
    note: input.note ?? '',
  });
}

/** Rows newest first: by date, then by when they were entered. `currency` adds `displayMinor`. */
export async function listTransactions(scope: Scope, query: TransactionsQuery): Promise<TransactionView[]> {
  const month = query.month;
  const rows = await scope.db
    .select({ row: transactions, currency: accounts.currency })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(
      and(
        mine(transactions, scope),
        month ? gte(transactions.date, `${month}-01`) : undefined,
        month ? lte(transactions.date, `${month}-${lastDayOfMonth(month)}`) : undefined,
        query.accountId ? eq(transactions.accountId, query.accountId) : undefined,
        // A category filter finds the rows that carry it as an extra category too.
        query.categoryId
          ? or(
              eq(transactions.categoryId, query.categoryId),
              arrayContains(transactions.extraCategoryIds, [query.categoryId]),
            )
          : undefined,
        query.tagId ? arrayContains(transactions.tagIds, [query.tagId]) : undefined,
        query.kind ? eq(transactions.kind, query.kind) : undefined,
      ),
    )
    .orderBy(desc(transactions.date), desc(transactions.createdAt));
  const views = await withBalanceBefore(
    scope,
    rows.map(({ row, currency }) => toTransactionView(row, currency)),
  );
  if (!query.currency) return views;
  const display: DisplayCurrency = query.currency;
  const rates = await loadRateBook(scope.db);
  return views.map((view) => ({
    ...view,
    displayMinor: rates.convert(view.amountMinor, view.currency, display, view.date),
  }));
}

/**
 * Gives each correction the account's balance just before it: the opening balance plus every row of the account
 * entered earlier. Set balance books the difference against the balance of that moment, so this is the "from" of
 * its "from → to".
 */
async function withBalanceBefore(scope: Scope, views: TransactionView[]): Promise<TransactionView[]> {
  const ids = views.filter((view) => view.kind === 'correction').map((view) => view.id);
  if (ids.length === 0) return views;
  const earlier = sql`coalesce((select sum(t2.amount_minor) from transactions t2 where t2.account_id = ${transactions.accountId} and t2.created_at < ${transactions.createdAt}), 0)`;
  const found = await scope.db
    .select({
      id: transactions.id,
      beforeMinor: sql<number>`${accounts.openingBalanceMinor} + ${earlier}`.mapWith(Number),
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(and(mine(transactions, scope), inArray(transactions.id, ids)));
  const before = new Map(found.map((row) => [row.id, row.beforeMinor]));
  return views.map((view) => (before.has(view.id) ? { ...view, balanceBeforeMinor: before.get(view.id)! } : view));
}

/**
 * Edits an expense, income, correction or crypto move. The amount arrives positive and keeps the
 * row's sign: fixed by the kind for expense, income and crypto moves, and the existing sign for a
 * correction (the shared patch schema takes positive amounts only). Transfers cannot be edited.
 */
export async function patchTransaction(scope: Scope, id: string, patch: TransactionPatch): Promise<TransactionView> {
  const [existing] = await scope.db
    .select()
    .from(transactions)
    .where(and(eq(transactions.id, id), mine(transactions, scope)));
  if (!existing) throw new HttpError(404, 'not_found');
  if (existing.kind === 'transfer') throw new HttpError(400, 'edit_transfer');

  const changes: Partial<typeof transactions.$inferInsert> = {};
  if (patch.amount !== undefined) {
    const minor = amountToMinor(patch.amount, 'amount');
    const negative =
      existing.kind === 'correction'
        ? existing.amountMinor < 0
        : existing.kind === 'expense' || existing.kind === 'to_crypto';
    changes.amountMinor = negative ? -minor : minor;
  }
  const touchesCategories =
    patch.categoryId !== undefined || patch.extraCategoryIds !== undefined || patch.tagIds !== undefined;
  if (touchesCategories) {
    if (existing.kind !== 'expense' && existing.kind !== 'income') throw new HttpError(400, 'category_kind_mismatch');
    if (patch.categoryId !== undefined) {
      await requireCategoryOfKind(scope, patch.categoryId, existing.kind);
      changes.categoryId = patch.categoryId;
    }
    // A new main category leaves the extras; new extras are checked like the main one.
    const extras = cleanExtraCategories(
      patch.extraCategoryIds ?? existing.extraCategoryIds,
      patch.categoryId ?? existing.categoryId,
    );
    if (patch.extraCategoryIds !== undefined) await requireExtraCategoriesOfKind(scope, extras, existing.kind);
    if (extras.join() !== existing.extraCategoryIds.join()) changes.extraCategoryIds = extras;
    if (patch.tagIds !== undefined) {
      const wanted = cleanTags(patch.tagIds);
      await requireTags(scope, wanted);
      if (wanted.join() !== existing.tagIds.join()) changes.tagIds = wanted;
    }
  }
  if (patch.date !== undefined) changes.date = patch.date;
  if (patch.note !== undefined) changes.note = patch.note;
  if (patch.originalAmount !== undefined) {
    changes.originalAmountMinor =
      patch.originalAmount === null ? null : amountToMinor(patch.originalAmount, 'originalAmount');
    changes.originalCurrency = patch.originalCurrency ?? null;
  }

  const currency = (await getAccountOrThrow(scope, existing.accountId)).currency;
  if (Object.keys(changes).length === 0) return toTransactionView(existing, currency);
  const [updated] = await scope.db
    .update(transactions)
    .set(changes)
    .where(and(eq(transactions.id, id), mine(transactions, scope)))
    .returning();
  return toTransactionView(updated!, currency);
}

/** Deletes a row; a transfer row takes the other side of its group with it. */
export async function deleteTransaction(scope: Scope, id: string): Promise<void> {
  await scope.db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(transactions)
      .where(and(eq(transactions.id, id), mine(transactions, scope)));
    if (!existing) throw new HttpError(404, 'not_found');
    await tx
      .delete(transactions)
      .where(
        and(
          mine(transactions, scope),
          existing.transferGroupId
            ? eq(transactions.transferGroupId, existing.transferGroupId)
            : eq(transactions.id, id),
        ),
      );
  });
}
