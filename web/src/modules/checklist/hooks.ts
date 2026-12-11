import type { DayItemView, DayView } from '@board/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/api';
import { changeCache, queryKeys, refresh } from '../../lib/queries';

/* Another day's list must never stand in for this one while it loads, so it opts out of keepPreviousData. */
export function useDay(date: string) {
  return useQuery({
    queryKey: queryKeys.day(date),
    queryFn: () => api<DayView>(`/api/checklist/days/${date}`),
    placeholderData: undefined,
  });
}

export function useAddDayItem(date: string) {
  const client = useQueryClient();
  const key = queryKeys.day(date);
  return useMutation({
    mutationFn: (text: string) =>
      api<DayItemView>(`/api/checklist/days/${date}/items`, { method: 'POST', body: { text } }),
    onSuccess: (item) => {
      // A new item belongs to this day and is open, so it can join the list before the day reloads.
      client.setQueryData<DayView>(key, (day) => day && { ...day, items: [...day.items, item] });
      refresh(client, key);
    },
  });
}

/**
 * Ticks an item on the viewed day. The answer only says whether the item is ticked on any day,
 * so the day is reloaded rather than patched from it.
 */
export function useToggleDayItem(date: string) {
  const client = useQueryClient();
  const key = queryKeys.day(date);
  return useMutation({
    mutationFn: ({ id, done }: { id: string; done: boolean }) =>
      api<DayItemView>(`/api/checklist/day-items/${id}`, { method: 'PATCH', body: { done, on: date } }),
    onMutate: ({ id, done }) =>
      changeCache<DayView>(client, key, (day) => ({
        ...day,
        items: day.items.map((item) => (item.id === id ? { ...item, done } : item)),
      })),
    onError: (_error, _variables, snapshot) => client.setQueryData(key, snapshot?.previous),
    onSettled: () => refresh(client, key),
  });
}

/**
 * Deletes a to-do from the day it was made for. A carried to-do shows on later days too, so it leaves
 * every loaded day at once and all of them reload. One that is already gone counts as deleted.
 */
export function useDeleteDayItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      try {
        await api<void>(`/api/checklist/day-items/${id}`, { method: 'DELETE' });
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    },
    onSuccess: (_answer, id) => {
      client.setQueriesData<DayView>(
        { queryKey: ['day'] },
        (day) => day && { ...day, items: day.items.filter((item) => item.id !== id) },
      );
      void client.invalidateQueries({ queryKey: ['day'] });
    },
  });
}

export function useSaveNote(date: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => api<void>(`/api/checklist/days/${date}/note`, { method: 'PUT', body: { body } }),
    onSuccess: (_result, body) => {
      // A page that opens again shows the cached day first, so the cache holds the note that was just saved.
      client.setQueryData<DayView>(queryKeys.day(date), (day) => (day === undefined ? day : { ...day, note: body }));
      refresh(client, queryKeys.day(date));
    },
  });
}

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
