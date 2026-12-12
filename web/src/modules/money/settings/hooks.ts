import type { CategoryCreate, CategoryPatch, CategoryView } from '@magnetary/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { queryKeys } from '../../../lib/queries';

/** Names and limits show on Home (the limit bars) and in the analytics, so those reload too. */
function useRefreshCategories() {
  const client = useQueryClient();
  return () => {
    for (const queryKey of [queryKeys.categories, ['home'], queryKeys.analytics]) {
      void client.invalidateQueries({ queryKey });
    }
  };
}

export function useCreateCategory() {
  const refresh = useRefreshCategories();
  return useMutation({
    mutationFn: (body: CategoryCreate) => api<CategoryView>('/api/money/categories', { method: 'POST', body }),
    onSuccess: refresh,
  });
}

export function useUpdateCategory() {
  const refresh = useRefreshCategories();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: CategoryPatch }) =>
      api<CategoryView>(`/api/money/categories/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: refresh,
  });
}
