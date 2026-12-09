import type {
  BillCreate,
  BillPatch,
  BillView,
  CategoryCreate,
  CategoryPatch,
  CategoryView,
} from '@board/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queries';

/** Every category, archived ones too; the screens pick the groups they need. */
export function useAllCategories() {
  return useQuery({
    queryKey: [...queryKeys.categories, 'all'],
    queryFn: () => api<CategoryView[]>('/api/categories?all=1'),
  });
}

export function useBills() {
  return useQuery({
    queryKey: ['bills'],
    queryFn: () => api<BillView[]>('/api/bills'),
  });
}

/** Names and limits show on the board (the limit bars and left to spend), so it reloads too. */
function useRefreshCategories() {
  const client = useQueryClient();
  return () => {
    for (const queryKey of [queryKeys.categories, ['board']]) {
      void client.invalidateQueries({ queryKey });
    }
  };
}

/** Bills feed the board's checklist, bill count and limits. */
function useRefreshBills() {
  const client = useQueryClient();
  return () => {
    for (const queryKey of [['bills'], ['checklist'], ['board']]) {
      void client.invalidateQueries({ queryKey });
    }
  };
}

export function useCreateCategory() {
  const refresh = useRefreshCategories();
  return useMutation({
    mutationFn: (body: CategoryCreate) =>
      api<CategoryView>('/api/categories', { method: 'POST', body }),
    onSuccess: refresh,
  });
}

export function useUpdateCategory() {
  const refresh = useRefreshCategories();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: CategoryPatch }) =>
      api<CategoryView>(`/api/categories/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: refresh,
  });
}

export function useCreateBill() {
  const refresh = useRefreshBills();
  return useMutation({
    mutationFn: (body: BillCreate) => api<BillView>('/api/bills', { method: 'POST', body }),
    onSuccess: refresh,
  });
}

export function useUpdateBill() {
  const refresh = useRefreshBills();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: BillPatch }) =>
      api<BillView>(`/api/bills/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: refresh,
  });
}
