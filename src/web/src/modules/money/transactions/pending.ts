import {
  monthOf,
  toMinor,
  type AccountView,
  type DisplayCurrency,
  type TransactionCreate,
  type TransactionPatch,
  type TransactionView,
} from '@magnetary/shared';
import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../../lib/queries';
import type { TransactionFilters } from './hooks';

/**
 * While offline mode is on, a change to an expense or income shows in the saved lists at once, since the server's own
 * answer may be days away. Totals the server works out (Home, analytics, balances) wait for it. Every list is loaded
 * again once the change went through or was refused, so nothing written here lasts.
 */

type List = TransactionView[] | undefined;
type ListKey = readonly [string, Partial<TransactionFilters>, DisplayCurrency | null];

function belongs(row: TransactionView, filters: Partial<TransactionFilters>): boolean {
  return (
    (!filters.month || monthOf(row.date) === filters.month) &&
    (!filters.kind || row.kind === filters.kind) &&
    (!filters.accountId || row.accountId === filters.accountId) &&
    (!filters.categoryId || [row.categoryId, ...row.extraCategoryIds].includes(filters.categoryId)) &&
    (!filters.tagId || row.tagIds.includes(filters.tagId))
  );
}

/** The amount in the list's currency at the rate another row of the lists was converted at; undefined without one. */
function shownIn(client: QueryClient, row: TransactionView, currency: DisplayCurrency | null): number | undefined {
  if (currency === null) return undefined;
  if (row.currency === currency) return row.amountMinor;
  for (const [key, list] of client.getQueriesData<TransactionView[]>({ queryKey: ['transactions'] })) {
    if (key[2] !== currency) continue;
    const like = list?.find((other) => other.currency === row.currency && other.amountMinor && other.displayMinor);
    if (like) return Math.round((row.amountMinor * like.displayMinor!) / like.amountMinor);
  }
  const accounts = client.getQueryData<{ accounts: AccountView[] }>([
    ...queryKeys.accounts,
    'list',
    currency,
  ])?.accounts;
  const like = accounts?.find((other) => other.currency === row.currency && other.balanceMinor && other.displayMinor);
  return like && Math.round((row.amountMinor * like.displayMinor!) / like.balanceMinor);
}

/** Puts `row` into every saved list it belongs to, newest day first, and takes it out of the others. */
function place(client: QueryClient, row: TransactionView): void {
  for (const [key] of client.getQueriesData<TransactionView[]>({ queryKey: ['transactions'] })) {
    const [, filters, currency] = key as unknown as ListKey;
    const displayMinor = shownIn(client, row, currency);
    const { displayMinor: _old, ...rest } = row;
    const shown = displayMinor === undefined ? rest : { ...rest, displayMinor };
    client.setQueryData<List>(key, (list) => {
      if (!list) return list;
      const others = list.filter((other) => other.id !== row.id);
      if (!belongs(row, filters)) return others.length === list.length ? list : others;
      const at = others.findIndex((other) => other.date <= row.date);
      return at === -1 ? [...others, shown] : [...others.slice(0, at), shown, ...others.slice(at)];
    });
  }
}

export function showCreated(client: QueryClient, body: TransactionCreate): void {
  const account = client
    .getQueryData<AccountView[]>(queryKeys.accounts)
    ?.find((candidate) => candidate.id === body.accountId);
  if (!account || !body.id) return;
  const amount = toMinor(body.amount);
  place(client, {
    id: body.id,
    accountId: account.id,
    kind: body.kind,
    amountMinor: body.kind === 'expense' ? -amount : amount,
    currency: account.currency,
    originalAmountMinor: body.originalAmount ? toMinor(body.originalAmount) : null,
    originalCurrency: body.originalCurrency ?? null,
    categoryId: body.categoryId,
    extraCategoryIds: body.extraCategoryIds ?? [],
    tagIds: body.tagIds ?? [],
    date: body.date,
    note: body.note ?? '',
    transferGroupId: null,
    billId: null,
    billMonth: null,
  });
}

function savedRow(client: QueryClient, id: string): TransactionView | undefined {
  for (const [, list] of client.getQueriesData<TransactionView[]>({ queryKey: ['transactions'] })) {
    const row = list?.find((candidate) => candidate.id === id);
    if (row) return row;
  }
  return undefined;
}

export function showPatched(client: QueryClient, id: string, patch: TransactionPatch): void {
  const row = savedRow(client, id);
  if (!row) return;
  const { amount, originalAmount, ...same } = patch;
  place(client, {
    ...row,
    ...same,
    ...(amount !== undefined && { amountMinor: Math.sign(row.amountMinor) * toMinor(amount) }),
    ...(originalAmount !== undefined && {
      originalAmountMinor: originalAmount === null ? null : toMinor(originalAmount),
    }),
  });
}

/** Deleting one side of a transfer deletes both. */
export function showDeleted(client: QueryClient, id: string): void {
  const group = savedRow(client, id)?.transferGroupId ?? null;
  client.setQueriesData<TransactionView[]>({ queryKey: ['transactions'] }, (list) =>
    list?.filter((row) => row.id !== id && (group === null || row.transferGroupId !== group)),
  );
}
