import type { AccountView, CategoryView, TagView } from '@magnetary/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queries';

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

/** The user's tags, by name. `enabled` false skips the request (a list whose rows carry none). */
export function useTags({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.tags,
    queryFn: () => api<TagView[]>('/api/money/tags'),
    enabled,
  });
}
