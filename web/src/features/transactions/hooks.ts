import type {
  AccountView,
  CategoryView,
  DisplayCurrency,
  TransactionCreate,
  TransactionPatch,
  TransactionView,
  TxKind,
} from '@board/shared';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { api, ApiError } from '../../lib/api';
import { queryKeys } from '../../lib/queries';

export type TransactionFilters = {
  month: string;
  accountId?: string;
  categoryId?: string;
  kind?: TxKind;
};

/** The transactions list, whatever its filters or currency. Invalidate this to reload every list. */
const TRANSACTIONS_KEY = ['transactions'] as const;

/** The request path, with its parameters always in the same order. `null` asks without display amounts. */
function listPath(filters: TransactionFilters, currency: DisplayCurrency | null): string {
  const query = new URLSearchParams({ month: filters.month });
  if (filters.accountId) query.set('accountId', filters.accountId);
  if (filters.categoryId) query.set('categoryId', filters.categoryId);
  if (filters.kind) query.set('kind', filters.kind);
  if (currency) query.set('currency', currency);
  return `/api/transactions?${query}`;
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
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === currency ? previous : undefined,
  });
}

/** Every account, archived ones too: old transactions still belong to them. */
export function useAllAccounts() {
  return useQuery({
    queryKey: [...queryKeys.accounts, 'all'],
    queryFn: () => api<AccountView[]>('/api/accounts?all=1'),
  });
}

/** Every category, archived ones too, and the system one that corrections are filed under. */
export function useAllCategories() {
  return useQuery({
    queryKey: [...queryKeys.categories, 'all'],
    queryFn: () => api<CategoryView[]>('/api/categories?all=1'),
  });
}

// Mutations. Money moved, so the board, the accounts and the lists are reloaded once they succeed.

function refresh(client: QueryClient, extra: QueryKey[] = []): void {
  for (const queryKey of [['board'], queryKeys.accounts, TRANSACTIONS_KEY, ...extra]) {
    void client.invalidateQueries({ queryKey });
  }
}

// A bill's payment is a transaction too, so changing or deleting one changes the bills checklist.
const BILLS: QueryKey[] = [['checklist']];

export function useCreateTransaction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: TransactionCreate) =>
      api<TransactionView>('/api/transactions', { method: 'POST', body }),
    onSuccess: () => refresh(client),
  });
}

export function usePatchTransaction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: TransactionPatch }) =>
      api<TransactionView>(`/api/transactions/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: () => refresh(client, BILLS),
  });
}

/** Deleting a transfer removes both sides. A transaction that is already gone counts as deleted. */
export function useDeleteTransaction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      try {
        await api<void>(`/api/transactions/${id}`, { method: 'DELETE' });
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    },
    onSuccess: () => refresh(client, BILLS),
  });
}
