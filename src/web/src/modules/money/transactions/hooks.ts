import type { DisplayCurrency, DraftRequest, DraftView, TransactionView, TxKind } from '@magnetary/shared';
import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../../lib/api';
import { invalidateMoney, queryKeys } from '../../../lib/queries';
import { offlineEnabled, queueable } from '../../../offline';
import { createTransactionFn, deleteTransactionFn, patchTransactionFn } from '../offline';
import { showCreated, showDeleted, showPatched } from './pending';

type ListFilters = {
  month?: string;
  accountId?: string;
  categoryId?: string;
  tagId?: string;
  kind?: TxKind;
};

export type TransactionFilters = ListFilters & { month: string };

/** The transactions list, whatever its filters or currency. Invalidate this to reload every list. */
const TRANSACTIONS_KEY = ['transactions'] as const;

/** The request path, with its parameters always in the same order. `null` asks without display amounts. */
function listPath(filters: ListFilters, currency: DisplayCurrency | null): string {
  const query = new URLSearchParams();
  if (filters.month) query.set('month', filters.month);
  if (filters.accountId) query.set('accountId', filters.accountId);
  if (filters.categoryId) query.set('categoryId', filters.categoryId);
  if (filters.tagId) query.set('tagId', filters.tagId);
  if (filters.kind) query.set('kind', filters.kind);
  if (currency) query.set('currency', currency);
  return `/api/money/transactions?${query}`;
}

export const transactionsQuery = (filters: TransactionFilters, currency: DisplayCurrency) =>
  queryOptions({
    queryKey: [...TRANSACTIONS_KEY, filters, currency],
    queryFn: async () => {
      try {
        return await api<TransactionView[]>(listPath(filters, currency));
      } catch (error) {
        if (error instanceof ApiError && error.status === 503 && error.code === 'rates_missing') {
          return api<TransactionView[]>(listPath(filters, null));
        }
        throw error;
      }
    },
  });

/**
 * One month of transactions, each with its amount in the display currency. Without exchange rates
 * the list still loads, just without those amounts. The previous list stays up while a filter
 * changes, but not across a currency switch, whose amounts would carry the wrong symbol.
 */
export function useTransactions(filters: TransactionFilters, currency: DisplayCurrency) {
  return useQuery({
    ...transactionsQuery(filters, currency),
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[2] === currency ? previous : undefined),
  });
}

export const accountTransactionsQuery = (accountId: string) =>
  queryOptions({
    queryKey: [...TRANSACTIONS_KEY, { accountId }, null],
    queryFn: () => api<TransactionView[]>(listPath({ accountId }, null)),
  });

/**
 * Every transaction of one account, whatever its date, in the account's own currency: its page works out the month
 * and the balance of each day from them. It sits under the same key as the lists, so a money change reloads it.
 */
export function useAccountTransactions(accountId: string) {
  return useQuery({
    ...accountTransactionsQuery(accountId),
  });
}

// Mutations. Money moved, so the board, the accounts and the lists are reloaded once they succeed.

/** A bill's payment is a transaction too, so changing or deleting one changes the month's bills and the bill's page. */
function invalidateMoneyAndBills(client: QueryClient): void {
  invalidateMoney(client);
  for (const queryKey of [queryKeys.billsMonth, queryKeys.bill]) void client.invalidateQueries({ queryKey });
}

/** Offline mode shows the change in the saved lists at once; a load already on its way must not put the old list back. */
async function showOffline(client: QueryClient, show: () => void): Promise<void> {
  if (!offlineEnabled()) return;
  await client.cancelQueries({ queryKey: TRANSACTIONS_KEY });
  show();
}

/** A refused change leaves the lists again. */
function reloadOffline(client: QueryClient): void {
  if (offlineEnabled()) void client.invalidateQueries({ queryKey: TRANSACTIONS_KEY });
}

export function useCreateTransaction() {
  const client = useQueryClient();
  return useMutation({
    ...queueable('money.createTransaction'),
    mutationFn: createTransactionFn,
    onMutate: (body) => showOffline(client, () => showCreated(client, body)),
    onError: () => reloadOffline(client),
    onSuccess: () => invalidateMoney(client),
  });
}

export function usePatchTransaction() {
  const client = useQueryClient();
  return useMutation({
    ...queueable('money.patchTransaction'),
    mutationFn: patchTransactionFn,
    onMutate: ({ id, patch }) => showOffline(client, () => showPatched(client, id, patch)),
    onError: () => reloadOffline(client),
    onSuccess: () => invalidateMoneyAndBills(client),
  });
}

/** Deleting a transfer removes both sides. A transaction that is already gone counts as deleted. */
export function useDeleteTransaction() {
  const client = useQueryClient();
  return useMutation({
    ...queueable('money.deleteTransaction'),
    mutationFn: deleteTransactionFn,
    onMutate: (id) => showOffline(client, () => showDeleted(client, id)),
    onError: () => reloadOffline(client),
    onSuccess: () => invalidateMoneyAndBills(client),
  });
}

/** The assistant's draft of one sentence, for Add expense or Add income to fill in. Nothing is saved. */
export function useDraft() {
  return useMutation({
    mutationFn: (body: DraftRequest) => api<DraftView>('/api/money/drafts', { method: 'POST', body, timeoutMs: null }),
  });
}
