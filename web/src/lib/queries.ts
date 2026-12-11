import type {
  AccountView,
  BillPay,
  BoardView,
  CategoryView,
  ChecklistItem,
  DayItemView,
  DayView,
  DisplayCurrency,
} from '@board/shared';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { api, ApiError } from './api';

export const queryKeys = {
  board: (currency: DisplayCurrency) => ['board', currency] as const,
  day: (date: string) => ['day', date] as const,
  checklist: (month: string) => ['checklist', month] as const,
  accounts: ['accounts'] as const,
  categories: ['categories'] as const,
  /** Every wallet list; its keys continue with the display currency. */
  wallets: ['wallets'] as const,
  /** One wallet's page; its keys continue with the display currency. */
  wallet: (id: string) => ['wallet', id] as const,
};

// Queries

export function useBoard(currency: DisplayCurrency) {
  return useQuery({
    queryKey: queryKeys.board(currency),
    queryFn: () => api<BoardView>(`/api/board?currency=${currency}`),
    // The numbers roll from the old currency's board to the new one instead of blanking.
    placeholderData: keepPreviousData,
  });
}

/* Another day's list must never stand in for this one while it loads, so it opts out of keepPreviousData. */
export function useDay(date: string) {
  return useQuery({
    queryKey: queryKeys.day(date),
    queryFn: () => api<DayView>(`/api/checklist/days/${date}`),
    placeholderData: undefined,
  });
}

/* Last month's bills must not stand in for this month's either. */
export function useChecklist(month: string) {
  return useQuery({
    queryKey: queryKeys.checklist(month),
    queryFn: () => api<ChecklistItem[]>(`/api/expenses/bills/checklist?month=${month}`),
    placeholderData: undefined,
  });
}

export function useAccounts() {
  return useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => api<AccountView[]>('/api/money/accounts'),
  });
}

export function useCategories() {
  return useQuery({
    queryKey: queryKeys.categories,
    queryFn: () => api<CategoryView[]>('/api/money/categories'),
  });
}

/** Every category, archived ones too, and the system one that corrections are filed under. */
export function useAllCategories() {
  return useQuery({
    queryKey: [...queryKeys.categories, 'all'],
    queryFn: () => api<CategoryView[]>('/api/money/categories?all=1'),
  });
}

/**
 * Money moved: everything that shows an amount reloads, wherever it is on screen (the board, the
 * account balances, the transaction lists, the spending report and the net worth history).
 */
export function invalidateMoney(client: QueryClient): void {
  const keys = [['board'], queryKeys.accounts, ['transactions'], ['spending'], ['networth']];
  for (const queryKey of keys) void client.invalidateQueries({ queryKey });
}

// Mutations. Each one refreshes its own list once it settles; paying a bill refreshes the money too.

function refresh(client: QueryClient, key: QueryKey): void {
  void client.invalidateQueries({ queryKey: key });
}

/** Paying or unpaying a bill adds or removes a transaction, so the money reloads with the checklist. */
function refreshWithMoney(client: QueryClient, key: QueryKey): void {
  invalidateMoney(client);
  refresh(client, key);
}

/** Shows a change in the cache at once and hands back what to restore if the request fails. */
async function changeCache<T>(client: QueryClient, key: QueryKey, change: (data: T) => T) {
  await client.cancelQueries({ queryKey: key });
  const previous = client.getQueryData<T>(key);
  client.setQueryData<T>(key, (data) => (data === undefined ? data : change(data)));
  return { previous };
}

export function useAddDayItem(date: string) {
  const client = useQueryClient();
  const key = queryKeys.day(date);
  return useMutation({
    mutationFn: (text: string) =>
      api<DayItemView>(`/api/checklist/days/${date}/items`, { method: 'POST', body: { text } }),
    onSuccess: (item) => {
      // A new item belongs to this day and is open, so it can join the list before the day reloads.
      client.setQueryData<DayView>(key, (day) => day && { ...day, items: [...day.items, item] });
      refresh(client, key);
    },
  });
}

/**
 * Ticks an item on the viewed day. The answer only says whether the item is ticked on any day,
 * so the day is reloaded rather than patched from it.
 */
export function useToggleDayItem(date: string) {
  const client = useQueryClient();
  const key = queryKeys.day(date);
  return useMutation({
    mutationFn: ({ id, done }: { id: string; done: boolean }) =>
      api<DayItemView>(`/api/checklist/day-items/${id}`, { method: 'PATCH', body: { done, on: date } }),
    onMutate: ({ id, done }) =>
      changeCache<DayView>(client, key, (day) => ({
        ...day,
        items: day.items.map((item) => (item.id === id ? { ...item, done } : item)),
      })),
    onError: (_error, _variables, snapshot) => client.setQueryData(key, snapshot?.previous),
    onSettled: () => refresh(client, key),
  });
}

/**
 * Deletes a to-do from the day it was made for. A carried to-do shows on later days too, so it leaves
 * every loaded day at once and all of them reload. One that is already gone counts as deleted.
 */
export function useDeleteDayItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      try {
        await api<void>(`/api/checklist/day-items/${id}`, { method: 'DELETE' });
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    },
    onSuccess: (_answer, id) => {
      client.setQueriesData<DayView>(
        { queryKey: ['day'] },
        (day) => day && { ...day, items: day.items.filter((item) => item.id !== id) },
      );
      void client.invalidateQueries({ queryKey: ['day'] });
    },
  });
}

export function useSaveNote(date: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => api<void>(`/api/checklist/days/${date}/note`, { method: 'PUT', body: { body } }),
    onSuccess: () => refresh(client, queryKeys.day(date)),
  });
}

export type PayBillInput = {
  billId: string;
  accountId: string;
  /** In the account's currency. Left out, the server converts the bill amount at today's rate. */
  amount?: string;
};

export function usePayBill(month: string) {
  const client = useQueryClient();
  const key = queryKeys.checklist(month);
  return useMutation({
    mutationFn: ({ billId, accountId, amount }: PayBillInput) => {
      const body: BillPay =
        amount === undefined ? { month, accountId } : { month, accountId, amount };
      return api<ChecklistItem>(`/api/expenses/bills/${billId}/pay`, { method: 'POST', body });
    },
    // The answer is the bill's checklist row for this month, so the row can show it right away.
    onSuccess: (paid) =>
      client.setQueryData<ChecklistItem[]>(key, (items) =>
        items?.map((item) => (item.billId === paid.billId ? paid : item)),
      ),
    // Also after a failure: "already paid" means the list on screen is out of date.
    onSettled: () => refreshWithMoney(client, key),
  });
}

export function useUnpayBill(month: string) {
  const client = useQueryClient();
  const key = queryKeys.checklist(month);
  return useMutation({
    mutationFn: (billId: string) =>
      api<void>(`/api/expenses/bills/${billId}/pay?month=${month}`, { method: 'DELETE' }),
    onMutate: (billId) =>
      changeCache<ChecklistItem[]>(client, key, (items) =>
        items.map((item) => (item.billId === billId ? { ...item, paid: null } : item)),
      ),
    onError: (_error, _billId, snapshot) => client.setQueryData(key, snapshot?.previous),
    onSettled: () => refreshWithMoney(client, key),
  });
}
