import type { DayView } from '@board/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queries';

/**
 * Saves the order of the day's own items (`ids` is exactly those items, in the new order). The list shows
 * the new order at once, goes back to the old one if saving fails, and the day is loaded again either way.
 */
export function useReorderDay(date: string) {
  const client = useQueryClient();
  const key = queryKeys.day(date);
  return useMutation({
    mutationFn: (ids: string[]) => api<void>(`/api/checklist/days/${date}/reorder`, { method: 'POST', body: { ids } }),
    onMutate: async (ids) => {
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<DayView>(key);
      client.setQueryData<DayView>(key, (day) => {
        if (!day) return day;
        const own = new Map(day.items.filter((i) => i.carriedFrom === null).map((i) => [i.id, i]));
        const carried = day.items.filter((i) => i.carriedFrom !== null);
        return { ...day, items: [...carried, ...ids.flatMap((id) => own.get(id) ?? [])] };
      });
      return { previous };
    },
    onError: (_error, _ids, context) => client.setQueryData(key, context?.previous),
    // Not returned: the call site's own callbacks (the toast, ending the drag) would wait for the reload.
    onSettled: () => {
      void client.invalidateQueries({ queryKey: key });
    },
  });
}
