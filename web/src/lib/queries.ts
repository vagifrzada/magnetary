import type { BoardView, DisplayCurrency } from '@board/shared';
import { keepPreviousData, useQuery, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { api } from './api';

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

export function useBoard(currency: DisplayCurrency) {
  return useQuery({
    queryKey: queryKeys.board(currency),
    queryFn: () => api<BoardView>(`/api/board?currency=${currency}`),
    // The numbers roll from the old currency's board to the new one instead of blanking.
    placeholderData: keepPreviousData,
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

/** Loads a list again once a mutation has settled. */
export function refresh(client: QueryClient, key: QueryKey): void {
  void client.invalidateQueries({ queryKey: key });
}

/** Shows a change in the cache at once and hands back what to restore if the request fails. */
export async function changeCache<T>(client: QueryClient, key: QueryKey, change: (data: T) => T) {
  await client.cancelQueries({ queryKey: key });
  const previous = client.getQueryData<T>(key);
  client.setQueryData<T>(key, (data) => (data === undefined ? data : change(data)));
  return { previous };
}
