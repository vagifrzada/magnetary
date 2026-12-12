import {
  CHECKLIST_TILES,
  type DayItemView,
  type DayView,
  type GreetingTile,
  type HomeView,
  type TodayTile,
} from '@board/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useToast } from '../../components/Toast';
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

/** Home's tiles with one to-do ticked or unticked on the Today tile, and the greeting's open count kept in step. */
function withTick(view: HomeView, id: string, done: boolean): HomeView {
  const today = view.tiles[CHECKLIST_TILES.today];
  if (today?.ok !== true) return view;
  const list = today.data as TodayTile;
  const changed = list.items.find((item) => item.id === id);
  if (changed === undefined || changed.done === done) return view;
  const tiles: HomeView['tiles'] = {
    ...view.tiles,
    [CHECKLIST_TILES.today]: {
      ok: true,
      data: { ...list, items: list.items.map((item) => (item.id === id ? { ...item, done } : item)) },
    },
  };
  const greeting = view.tiles[CHECKLIST_TILES.greeting];
  if (greeting?.ok === true) {
    const counts = greeting.data as GreetingTile;
    tiles[CHECKLIST_TILES.greeting] = { ok: true, data: { ...counts, open: counts.open + (done ? -1 : 1) } };
  }
  return { ...view, tiles };
}

const TILE_TICK_KEY = ['checklist', 'tile-tick'];

/**
 * Ticks a to-do on Home's Today tile, on the date the tile was loaded for (the phone's clock may have passed midnight
 * since). Every loaded Home shows the tick at once. If saving fails, that one to-do goes back and the others stay as
 * they are, so ticks that overlap never undo each other. Home and that day reload once the last tick is over, and
 * the failure toast is shown here so it outlives the tile.
 */
export function useToggleTileItem() {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationKey: TILE_TICK_KEY,
    mutationFn: ({ id, done, date }: { id: string; done: boolean; date: string }) =>
      api<DayItemView>(`/api/checklist/day-items/${id}`, { method: 'PATCH', body: { done, on: date } }),
    onMutate: async ({ id, done }) => {
      await client.cancelQueries({ queryKey: ['home'] });
      client.setQueriesData<HomeView>({ queryKey: ['home'] }, (view) => view && withTick(view, id, done));
    },
    onError: (_error, { id, done }) => {
      client.setQueriesData<HomeView>({ queryKey: ['home'] }, (view) => view && withTick(view, id, !done));
      toast('Couldn’t update the to-do. Try again.');
    },
    onSettled: (_item, _error, { date }) => {
      // This tick still counts as pending here, so 1 means no other tick is waiting for its answer.
      if (client.isMutating({ mutationKey: TILE_TICK_KEY }) <= 1) refresh(client, ['home']);
      refresh(client, queryKeys.day(date));
    },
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
 * Saves the order of the day's own items (`ids` is exactly those items, in the new order). The list shows the new
 * order at once. A failure is reported here, so it outlives the page. When a save fails and no other one is
 * waiting, the order from before the first of the overlapping saves comes back; while another is waiting, the cache
 * is left to it. The day loads again once the last save is over.
 */
export function useReorderDay(date: string) {
  const client = useQueryClient();
  const toast = useToast();
  const key = queryKeys.day(date);
  const mutationKey = ['day', 'reorder', date];
  // The day as it was before the first of the saves that overlap.
  const before = useRef<DayView | undefined>(undefined);
  return useMutation({
    mutationKey,
    mutationFn: (ids: string[]) => api<void>(`/api/checklist/days/${date}/reorder`, { method: 'POST', body: { ids } }),
    onMutate: async (ids) => {
      const { previous } = await changeCache<DayView>(client, key, (day) => {
        const own = new Map(day.items.filter((i) => i.carriedFrom === null).map((i) => [i.id, i]));
        const carried = day.items.filter((i) => i.carriedFrom !== null);
        return { ...day, items: [...carried, ...ids.flatMap((id) => own.get(id) ?? [])] };
      });
      before.current ??= previous;
    },
    onError: async () => {
      toast('Couldn’t save the order. Try again.');
      // This save still counts as pending here, so 1 means no other save is waiting for its answer.
      await Promise.resolve();
      if (client.isMutating({ mutationKey }) <= 1 && before.current !== undefined) {
        client.setQueryData(key, before.current);
      }
    },
    onSettled: () => {
      // Not returned, so this save can finish while the check waits a beat.
      void Promise.resolve().then(() => {
        if (client.isMutating({ mutationKey }) > 1) return;
        before.current = undefined;
        refresh(client, key);
      });
    },
  });
}
