import type { TagCreate, TagPatch, TagView } from '@magnetary/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { invalidateMoney, queryKeys } from '../../../lib/queries';

/** Keeps the cached list in name order, as the server sends it. */
function byName(a: TagView, b: TagView): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

/** The new tag joins the cached list at once, so a sheet that made it can show it picked before the list reloads. */
export function useCreateTag() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: TagCreate) => api<TagView>('/api/money/tags', { method: 'POST', body }),
    onSuccess: (created) => {
      client.setQueryData<TagView[]>(queryKeys.tags, (list) =>
        list === undefined || list.some((tag) => tag.id === created.id) ? list : [...list, created].sort(byName),
      );
      void client.invalidateQueries({ queryKey: queryKeys.tags });
    },
  });
}

export function useRenameTag() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: TagPatch }) =>
      api<TagView>(`/api/money/tags/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: () => void client.invalidateQueries({ queryKey: queryKeys.tags }),
  });
}

/** Deleting a tag takes it off every row, so the lists reload too. */
export function useDeleteTag() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/api/money/tags/${id}`, { method: 'DELETE' }),
    onSuccess: () => invalidateMoney(client),
  });
}
