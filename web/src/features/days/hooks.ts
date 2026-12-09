import type { DayView } from '@board/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queries';

/**
 * Saves the order of the day's own items (`ids` is exactly those items, in the new order). The list shows
 * the new order at once; afterwards the day is loaded again, which also puts the old order back after a failure.
 */
export function useReorderDay(date: string) {
  const client = useQueryClient();
  const key = queryKeys.day(date);
  return useMutation({
    mutationFn: (ids: string[]) =>
      api<void>(`/api/days/${date}/reorder`, { method: 'POST', body: { ids } }),
    onMutate: async (ids) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<DayView>(key, (day) => {
        if (!day) return day;
        const own = new Map(day.items.filter((i) => i.carriedFrom === null).map((i) => [i.id, i]));
        const carried = day.items.filter((i) => i.carriedFrom !== null);
        return { ...day, items: [...carried, ...ids.flatMap((id) => own.get(id) ?? [])] };
      });
    },
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
}
