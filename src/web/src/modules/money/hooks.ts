import type { AccountView, CategoryView, TagView } from '@magnetary/shared';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queries';

export const accountsQuery = () =>
  queryOptions({
    queryKey: queryKeys.accounts,
    queryFn: () => api<AccountView[]>('/api/money/accounts'),
  });

export function useAccounts() {
  return useQuery({
    ...accountsQuery(),
  });
}

export const allAccountsQuery = () =>
  queryOptions({
    queryKey: queryKeys.allAccounts,
    queryFn: () => api<AccountView[]>('/api/money/accounts?all=1'),
  });

/** Every account, archived ones too: old transactions and bills still belong to them. */
export function useAllAccounts() {
  return useQuery({
    ...allAccountsQuery(),
  });
}

export const categoriesQuery = () =>
  queryOptions({
    queryKey: queryKeys.categories,
    queryFn: () => api<CategoryView[]>('/api/money/categories'),
  });

export function useCategories() {
  return useQuery({
    ...categoriesQuery(),
  });
}

export const allCategoriesQuery = () =>
  queryOptions({
    queryKey: [...queryKeys.categories, 'all'],
    queryFn: () => api<CategoryView[]>('/api/money/categories?all=1'),
  });

/** Every category, archived ones too, and the system one that corrections are filed under. */
export function useAllCategories() {
  return useQuery({
    ...allCategoriesQuery(),
  });
}

export const tagsQuery = () =>
  queryOptions({
    queryKey: queryKeys.tags,
    queryFn: () => api<TagView[]>('/api/money/tags'),
  });

/** The user's tags, by name. `enabled` false skips the request (a list whose rows carry none). */
export function useTags({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    ...tagsQuery(),
    enabled,
  });
}
