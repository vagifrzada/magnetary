import type { AccountView, CategoryView, DisplayCurrency, NetworthPoint } from '@board/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queries';

export const NETWORTH_DAYS = 365;

/** Each answer carries its currency, so the old amounts keep their own symbol while a switch reloads. */
export type NetworthData = { currency: DisplayCurrency; points: NetworthPoint[] };

export function useAccounts() {
  return useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => api<AccountView[]>('/api/money/accounts'),
  });
}

/** Every account, archived ones too: old transactions and bills still belong to them. */
export function useAllAccounts() {
  return useQuery({
    queryKey: queryKeys.allAccounts,
    queryFn: () => api<AccountView[]>('/api/money/accounts?all=1'),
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

export function useNetworth(currency: DisplayCurrency) {
  return useQuery({
    queryKey: ['networth', currency, NETWORTH_DAYS] as const,
    queryFn: async (): Promise<NetworthData> => ({
      currency,
      points: await api<NetworthPoint[]>(`/api/money/networth?currency=${currency}&days=${NETWORTH_DAYS}`),
    }),
  });
}
