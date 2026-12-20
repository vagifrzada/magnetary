import type { DisplayCurrency, DraftRequest, DraftView, TransactionView, TxKind } from '@magnetary/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../../lib/api';
import { invalidateMoney, queryKeys } from '../../../lib/queries';
import { queueable } from '../../../offline';
import { createTransactionFn, deleteTransactionFn, patchTransactionFn } from '../offline';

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

/**
 * One month of transactions, each with its amount in the display currency. Without exchange rates
 * the list still loads, just without those amounts. The previous list stays up while a filter
 * changes, but not across a currency switch, whose amounts would carry the wrong symbol.
 */
export function useTransactions(filters: TransactionFilters, currency: DisplayCurrency) {
  return useQuery({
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
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[2] === currency ? previous : undefined),
  });
}

/**
 * Every transaction of one account, whatever its date, in the account's own currency: its page works out the month
 * and the balance of each day from them. It sits under the same key as the lists, so a money change reloads it.
 */
export function useAccountTransactions(accountId: string) {
  return useQuery({
    queryKey: [...TRANSACTIONS_KEY, { accountId }, null],
    queryFn: () => api<TransactionView[]>(listPath({ accountId }, null)),
  });
}

// Mutations. Money moved, so the board, the accounts and the lists are reloaded once they succeed.

/** A bill's payment is a transaction too, so changing or deleting one changes the month's bills and the bill's page. */
function invalidateMoneyAndBills(client: QueryClient): void {
  invalidateMoney(client);
  for (const queryKey of [queryKeys.billsMonth, queryKeys.bill]) void client.invalidateQueries({ queryKey });
}

export function useCreateTransaction() {
  const client = useQueryClient();
  return useMutation({
    ...queueable('money.createTransaction'),
    mutationFn: createTransactionFn,
    onSuccess: () => invalidateMoney(client),
  });
}

export function usePatchTransaction() {
  const client = useQueryClient();
  return useMutation({
    ...queueable('money.patchTransaction'),
    mutationFn: patchTransactionFn,
    onSuccess: () => invalidateMoneyAndBills(client),
  });
}

/** Deleting a transfer removes both sides. A transaction that is already gone counts as deleted. */
export function useDeleteTransaction() {
  const client = useQueryClient();
  return useMutation({
    ...queueable('money.deleteTransaction'),
    mutationFn: deleteTransactionFn,
    onSuccess: () => invalidateMoneyAndBills(client),
  });
}

/** The assistant's draft of one sentence, for Add expense or Add income to fill in. Nothing is saved. */
export function useDraft() {
  return useMutation({
    mutationFn: (body: DraftRequest) => api<DraftView>('/api/money/drafts', { method: 'POST', body }),
  });
}
