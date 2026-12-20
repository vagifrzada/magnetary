import type { TagView } from '@magnetary/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { invalidateMoney, queryKeys } from '../../../lib/queries';
import { offlineEnabled, queueable } from '../../../offline';
import { createTagFn, renameTagFn, type TagCreateWithId } from '../offline';

/** Keeps the cached list in name order, as the server sends it. */
function byName(a: TagView, b: TagView): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

/** The new tag joins the cached list at once, so a sheet that made it can show it picked before the list reloads. */
export function useCreateTag() {
  const client = useQueryClient();
  return useMutation({
    ...queueable('money.createTag'),
    mutationFn: createTagFn,
    // Offline mode: the tag is usable at once, even while its create waits in the queue.
    onMutate: (body: TagCreateWithId) => {
      if (!offlineEnabled()) return;
      client.setQueryData<TagView[]>(queryKeys.tags, (list) =>
        list === undefined || list.some((tag) => tag.id === body.id)
          ? list
          : [...list, { id: body.id, name: body.name, uses: 0 }].sort(byName),
      );
    },
    onError: (_error, body) => {
      if (!offlineEnabled()) return;
      client.setQueryData<TagView[]>(queryKeys.tags, (list) => list?.filter((tag) => tag.id !== body.id));
    },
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
    ...queueable('money.renameTag'),
    mutationFn: renameTagFn,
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
