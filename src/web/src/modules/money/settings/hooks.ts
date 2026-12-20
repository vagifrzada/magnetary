import type { CategoryUsage, CategoryView } from '@magnetary/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { queryKeys } from '../../../lib/queries';
import { offlineEnabled, queueable } from '../../../offline';
import { createCategoryFn, updateCategoryFn, type CategoryCreateWithId } from '../offline';

/** Names and limits show on Home (the limit bars) and in the analytics, so those reload too. */
function useRefreshCategories() {
  const client = useQueryClient();
  return () => {
    for (const queryKey of [queryKeys.categories, ['home'], queryKeys.analytics]) {
      void client.invalidateQueries({ queryKey });
    }
  };
}

/**
 * The new category joins the cached lists at once (both the active one and the one with archived categories), so a
 * sheet that made it can show it picked before the lists reload.
 */
export function useCreateCategory() {
  const client = useQueryClient();
  const refresh = useRefreshCategories();
  const add = (created: CategoryView) => (list: CategoryView[] | undefined) =>
    list === undefined || list.some((category) => category.id === created.id) ? list : [...list, created];
  const addToLists = (created: CategoryView) => {
    client.setQueryData<CategoryView[]>(queryKeys.categories, add(created));
    client.setQueryData<CategoryView[]>([...queryKeys.categories, 'all'], add(created));
  };
  return useMutation({
    ...queueable('money.createCategory'),
    mutationFn: createCategoryFn,
    // Offline mode: the category is usable at once, even while its create waits in the queue.
    onMutate: (body: CategoryCreateWithId) => {
      if (!offlineEnabled()) return;
      addToLists({
        id: body.id,
        name: body.name,
        kind: body.kind,
        limitMinor: null,
        limitCurrency: null,
        position: Number.MAX_SAFE_INTEGER,
        archived: false,
      });
    },
    onError: (_error, body) => {
      if (!offlineEnabled()) return;
      const remove = (list: CategoryView[] | undefined) => list?.filter((category) => category.id !== body.id);
      client.setQueryData<CategoryView[]>(queryKeys.categories, remove);
      client.setQueryData<CategoryView[]>([...queryKeys.categories, 'all'], remove);
    },
    onSuccess: (created) => {
      // The stored category replaces the stand-in made when the change was queued.
      const replace = (list: CategoryView[] | undefined) =>
        list?.some((category) => category.id === created.id)
          ? list.map((category) => (category.id === created.id ? created : category))
          : add(created)(list);
      client.setQueryData<CategoryView[]>(queryKeys.categories, replace);
      client.setQueryData<CategoryView[]>([...queryKeys.categories, 'all'], replace);
      refresh();
    },
  });
}

export function useUpdateCategory() {
  const refresh = useRefreshCategories();
  return useMutation({
    ...queueable('money.updateCategory'),
    mutationFn: updateCategoryFn,
    onSuccess: refresh,
  });
}

/** What still uses a category, read fresh each time it is asked (before a delete). */
export function useCategoryUsage(id: string | null) {
  return useQuery({
    queryKey: ['category-usage', id],
    queryFn: () => api<CategoryUsage>(`/api/money/categories/${id}/usage`),
    enabled: id !== null,
    staleTime: 0,
    gcTime: 0,
  });
}

/**
 * Deletes an archived category for good, moving what uses it to `moveTo`. Transactions, bills and the analytics
 * all show category names, so everything reloads.
 */
export function useDeleteCategory() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, moveTo }: { id: string; moveTo: string | null }) =>
      api<void>(`/api/money/categories/${id}${moveTo ? `?moveTo=${moveTo}` : ''}`, { method: 'DELETE' }),
    // The usage of the category just deleted is the one thing not to ask for again.
    onSuccess: () => void client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'category-usage' }),
  });
}
