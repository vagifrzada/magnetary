import {
  CHECKLIST_TILES,
  type ChecklistStatsView,
  type StatsKind,
  keepSubItemTicks,
  tickAll,
  tickSubItem,
  type DayItemView,
  type DayView,
  type FillResult,
  type GreetingTile,
  type HomeView,
  type TodayTile,
} from '@magnetary/shared';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useToast } from '../../components/Toast';
import { api } from '../../lib/api';
import { tr } from '../../lib/i18n';
import { afterLastMutation, changeCache, queryKeys, refresh } from '../../lib/queries';
import { offlineEnabled, queueable } from '../../offline';
import { messages } from './messages';
import { todoFns } from './offline';

/**
 * Mutations that change one day's to-dos share this scope, so the server applies them in the order they were made (a
 * tick, then an untick, or a sub-item tick after a reorder of the same to-do) while each still shows at once.
 */
const dayScope = (date: string) => `day:${date}`;

export const dayQuery = (date: string) =>
  queryOptions({
    queryKey: queryKeys.day(date),
    queryFn: () => api<DayView>(`/api/checklist/days/${date}`),
  });

/* Another day's list must never stand in for this one while it loads, so it opts out of keepPreviousData. */
export function useDay(date: string) {
  return useQuery({
    ...dayQuery(date),
    placeholderData: undefined,
  });
}

export const checklistStatsQuery = (kind: StatsKind, period: string) =>
  queryOptions({
    queryKey: ['checklist-stats', kind, period],
    queryFn: () => api<ChecklistStatsView>(`/api/checklist/stats?kind=${kind}&period=${period}`),
  });

/* Another period's stats must never stand in for this one while it loads. Fetched afresh on every visit. */
export function useChecklistStats(kind: StatsKind, period: string) {
  return useQuery({
    ...checklistStatsQuery(kind, period),
    placeholderData: undefined,
  });
}

/**
 * Adds a one-off to-do. It shows on the day at once under a client id, the id the server stores it by, so a repeated
 * request is safe; if the server refuses it, it leaves again.
 */
export function useAddDayItem(date: string) {
  const client = useQueryClient();
  const key = queryKeys.day(date);
  return useMutation({
    ...queueable('checklist.addTodo', dayScope(date)),
    mutationFn: todoFns.addTodo,
    onMutate: ({ id, text }) =>
      changeCache<DayView>(client, key, (day) => ({
        ...day,
        items: [...day.items, { id, text, done: false, carriedFrom: null, templateItemId: null, preview: false }],
      })),
    onError: (_error, { id }) => {
      client.setQueryData<DayView>(key, (day) => day && { ...day, items: day.items.filter((item) => item.id !== id) });
    },
    onSuccess: (item) => {
      // The new item belongs to this day and is open: it is already listed under its id.
      client.setQueryData<DayView>(
        key,
        (day) => day && { ...day, items: day.items.map((other) => (other.id === item.id ? item : other)) },
      );
      refresh(client, key);
    },
  });
}

/**
 * The day with one item's tick set to `done`: the item and all its sub-items, or with `sub` (a sub-item's path) that
 * sub-item and everything under it, each level above then ticked only while all of its sub-items are.
 */
function withDayTick(day: DayView, id: string, done: boolean, sub?: readonly number[]): DayView {
  return { ...day, items: day.items.map((item) => (item.id === id ? tickItem(item, done, sub) : item)) };
}

function tickItem(item: DayItemView, done: boolean, sub?: readonly number[]): DayItemView {
  if (sub === undefined)
    return item.subItems ? { ...item, done, subItems: tickAll(item.subItems, done) } : { ...item, done };
  const subItems = tickSubItem(item.subItems ?? [], sub, done);
  return subItems ? { ...item, subItems, done: subItems.every((s) => s.done) } : item;
}

/**
 * Ticks an item on the viewed day; a preview is stored by the tick, which gives it a new id. The day shows the tick at
 * once. If saving fails, that one item goes back and the others stay as they are, so ticks that overlap never undo each
 * other, and the failure is reported here. The answer only says whether the item is ticked on any day, so the day
 * reloads rather than being patched from it, once the last tick is over.
 */
export function useToggleDayItem(date: string) {
  const client = useQueryClient();
  const toast = useToast();
  const key = queryKeys.day(date);
  const mutationKey = ['day', 'toggle', date];
  return useMutation({
    ...queueable('checklist.tickTodo', dayScope(date)),
    mutationKey,
    mutationFn: todoFns.tickTodo,
    onMutate: ({ item, done, sub }) => changeCache<DayView>(client, key, (day) => withDayTick(day, item.id, done, sub)),
    onError: (_error, { item, done, sub }) => {
      client.setQueryData<DayView>(key, (day) => day && withDayTick(day, item.id, !done, sub));
      toast(tr(messages).updateTodoFailed, 'error');
    },
    onSettled: () => afterLastMutation(client, mutationKey, () => refresh(client, key)),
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
/** The tile's date comes with each tick, so all of its ticks share one scope and reach the server in order. */
const TILE_TICK_SCOPE = 'checklist:tile-tick';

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
    ...queueable('checklist.tickTile', TILE_TICK_SCOPE),
    mutationKey: TILE_TICK_KEY,
    mutationFn: todoFns.tickTile,
    onMutate: async ({ id, done }) => {
      await client.cancelQueries({ queryKey: ['home'] });
      client.setQueriesData<HomeView>({ queryKey: ['home'] }, (view) => view && withTick(view, id, done));
    },
    onError: (_error, { id, done }) => {
      client.setQueriesData<HomeView>({ queryKey: ['home'] }, (view) => view && withTick(view, id, !done));
      toast(tr(messages).updateTodoFailed, 'error');
    },
    onSettled: (_item, _error, { date }) => {
      refresh(client, queryKeys.day(date));
      afterLastMutation(client, TILE_TICK_KEY, () => refresh(client, ['home']));
    },
  });
}

/**
 * Edits one to-do of the day, its text and sub-items, whether it came from a template or not; the template is not
 * touched. A preview is stored by the edit. The day, and Home, reload once it is saved.
 */
export function useEditDayItem(date: string) {
  const client = useQueryClient();
  return useMutation({
    ...queueable('checklist.editTodo', dayScope(date)),
    mutationFn: todoFns.editTodo,
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['day'] });
      void client.invalidateQueries({ queryKey: ['home'] });
    },
  });
}

/**
 * Deletes a to-do from the day it was made for; a preview is removed through its template item and the day. A carried
 * to-do shows on later days too, so it leaves every loaded day at once and all of them reload. A stored to-do that is
 * already gone counts as deleted. After a preview is acted on, success or failure, its day reloads.
 */
export function useDeleteDayItem(date: string) {
  const client = useQueryClient();
  return useMutation({
    ...queueable('checklist.deleteTodo', dayScope(date)),
    mutationFn: todoFns.deleteTodo,
    // Offline, the row leaves at once, as the change may wait for the server a long time; a refusal puts it back.
    onMutate: async ({ item }) => {
      if (!offlineEnabled()) return { days: [] };
      const filter = { queryKey: item.preview ? queryKeys.day(date) : ['day'] };
      await client.cancelQueries(filter);
      const days = client.getQueriesData<DayView>(filter);
      client.setQueriesData<DayView>(
        filter,
        (day) => day && { ...day, items: day.items.filter((other) => other.id !== item.id) },
      );
      return { days };
    },
    onSuccess: (_answer, { item }) => {
      // A preview is only on its own day, whose other days have their own previews with the same template item.
      client.setQueriesData<DayView>(
        { queryKey: item.preview ? queryKeys.day(date) : ['day'] },
        (day) => day && { ...day, items: day.items.filter((other) => other.id !== item.id) },
      );
      void client.invalidateQueries({ queryKey: ['day'] });
    },
    onError: (_error, { item }, context) => {
      for (const [queryKey, day] of context?.days ?? []) client.setQueryData(queryKey, day);
      if (item.preview) refresh(client, queryKeys.day(date));
    },
  });
}

/**
 * Archive checklist: the day's to-dos move into its Archived fold. The day shows the answer at once; other days (a
 * carried to-do leaves them too) and Home reload.
 */
export function useArchiveDay(date: string) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    scope: { id: dayScope(date) },
    mutationFn: () => api<DayView>(`/api/checklist/days/${date}/archive`, { method: 'POST' }),
    onSuccess: (day) => {
      client.setQueryData(queryKeys.day(date), day);
      for (const queryKey of [['day'], ['home']]) void client.invalidateQueries({ queryKey });
      toast(tr(messages).checklistArchived);
    },
    onError: () => toast(tr(messages).archiveFailed, 'error'),
  });
}

/** Brings the day's archived to-dos back onto it, as they were. */
export function useRestoreDay(date: string) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    scope: { id: dayScope(date) },
    mutationFn: () => api<DayView>(`/api/checklist/days/${date}/restore`, { method: 'POST' }),
    onSuccess: (day) => {
      client.setQueryData(queryKeys.day(date), day);
      for (const queryKey of [['day'], ['home']]) void client.invalidateQueries({ queryKey });
      toast(tr(messages).checklistRestored);
    },
    onError: () => toast(tr(messages).restoreFailed, 'error'),
  });
}

/** Deletes the day's archived to-dos for good; the fold goes at once. The confirmation box reports a failure. */
export function useDeleteArchived(date: string) {
  const client = useQueryClient();
  return useMutation({
    scope: { id: dayScope(date) },
    mutationFn: () => api<void>(`/api/checklist/days/${date}/archived`, { method: 'DELETE' }),
    onSuccess: () => {
      client.setQueriesData<DayView>({ queryKey: queryKeys.day(date) }, (day) => day && { ...day, archived: [] });
      void client.invalidateQueries({ queryKey: ['day'] });
    },
  });
}

/**
 * Fills the day from a template: the day shows the answer at once, and Home reloads since today's tiles may have
 * changed. The toast is shown here, so it still comes when the sheet was dismissed while the fill ran. A repeated fill
 * adds nothing new, so a retry is safe.
 */
export function useFillDay(date: string) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    scope: { id: dayScope(date) },
    mutationFn: ({ templateId }: { templateId: string; name: string }) =>
      api<FillResult>(`/api/checklist/days/${date}/fill`, { method: 'POST', body: { templateId } }),
    onSuccess: ({ added, day }, { name }) => {
      client.setQueryData(queryKeys.day(date), day);
      refresh(client, ['home']);
      toast(added === 0 ? tr(messages).nothingToAdd(name) : tr(messages).filledFrom(name));
    },
    onError: () => toast(tr(messages).fillFailed, 'error'),
  });
}

/**
 * Saves the day's note. A page that opens again shows the cached day first, so the cache holds the note from the
 * moment it is sent: coming back to the day while the save is on its way shows what was typed. Saves of one day go to
 * the server one after another, and an answer only writes the cache, and the day only reloads, once no newer save is
 * waiting, so an older save never puts its text over a newer one. If a save fails the note from before comes back,
 * unless a later save has replaced it. The failure is reported
 * here, not per call: a save sent as the owner leaves the day has no component left to report it.
 */
export function useSaveNote(date: string) {
  const client = useQueryClient();
  const toast = useToast();
  const key = queryKeys.day(date);
  const mutationKey = ['day', 'note', date];
  return useMutation({
    ...queueable('checklist.saveNote', `day-note:${date}`),
    mutationKey,
    mutationFn: todoFns.saveNote,
    onMutate: async ({ body }) => {
      const { previous } = await changeCache<DayView>(client, key, (day) => ({ ...day, note: body }));
      return { note: previous?.note };
    },
    onSuccess: ({ updatedAt }, { body }) => {
      // This save still counts as pending here, so 1 means no newer save is waiting.
      if (client.isMutating({ mutationKey }) <= 1) {
        client.setQueryData<DayView>(key, (day) =>
          day === undefined ? day : { ...day, note: body, noteUpdatedAt: updatedAt },
        );
      }
    },
    onError: (_error, { body }, context) => {
      const before = context?.note;
      if (before !== undefined) {
        client.setQueryData<DayView>(key, (day) => (day?.note === body ? { ...day, note: before } : day));
      }
      toast(tr(messages).saveNoteFailed, 'error');
    },
    onSettled: () => afterLastMutation(client, mutationKey, () => refresh(client, key)),
  });
}

/**
 * Saves the order of the day's own items (`ids` is exactly those items, in the new order; carried rows stay first and
 * previews last). The list shows the new order at once. A failure is reported here, so it outlives the page. When a
 * save fails and no other one is waiting, the order from before the first of the overlapping saves comes back; while
 * another is waiting, the cache is left to it. The day loads again once the last save is over.
 */
export function useReorderDay(date: string) {
  const client = useQueryClient();
  const toast = useToast();
  const key = queryKeys.day(date);
  const mutationKey = ['day', 'reorder', date];
  // The day as it was before the first of the saves that overlap.
  const before = useRef<DayView | undefined>(undefined);
  return useMutation({
    ...queueable('checklist.reorderTodos', dayScope(date)),
    mutationKey,
    mutationFn: todoFns.reorderTodos,
    onMutate: async ({ ids }) => {
      const { previous } = await changeCache<DayView>(client, key, (day) => {
        const own = new Map(day.items.filter((i) => i.carriedFrom === null && !i.preview).map((i) => [i.id, i]));
        const carried = day.items.filter((i) => i.carriedFrom !== null);
        const previews = day.items.filter((i) => i.preview);
        return { ...day, items: [...carried, ...ids.flatMap((id) => own.get(id) ?? []), ...previews] };
      });
      before.current ??= previous;
    },
    onError: async () => {
      toast(tr(messages).saveOrderFailed, 'error');
      // This save still counts as pending here, so 1 means no other save is waiting for its answer.
      await Promise.resolve();
      if (client.isMutating({ mutationKey }) <= 1 && before.current !== undefined) {
        client.setQueryData(key, before.current);
      }
    },
    onSettled: () =>
      afterLastMutation(client, mutationKey, () => {
        before.current = undefined;
        refresh(client, key);
      }),
  });
}

/**
 * Saves a new order of a to-do's sub-items: `subItems` is its whole list with one level put in a new order. The day
 * shows it at once, each sub-item keeping its tick the way the server keeps them (by text among its siblings). A
 * failure is reported here; when no other order is waiting the day from before comes back. The day reloads once the
 * last save is over.
 */
export function useReorderSubItems(date: string) {
  const client = useQueryClient();
  const toast = useToast();
  const key = queryKeys.day(date);
  const mutationKey = ['day', 'sub-order', date];
  // The day as it was before the first of the saves that overlap.
  const before = useRef<DayView | undefined>(undefined);
  return useMutation({
    ...queueable('checklist.reorderSubItems', dayScope(date)),
    mutationKey,
    mutationFn: todoFns.reorderSubItems,
    onMutate: async ({ item, subItems }) => {
      const { previous } = await changeCache<DayView>(client, key, (day) => ({
        ...day,
        items: day.items.map((other) =>
          other.id === item.id ? { ...other, subItems: keepSubItemTicks(other.subItems ?? [], subItems) } : other,
        ),
      }));
      before.current ??= previous;
    },
    onError: async () => {
      toast(tr(messages).saveOrderFailed, 'error');
      // This save still counts as pending here, so 1 means no other save is waiting for its answer.
      await Promise.resolve();
      if (client.isMutating({ mutationKey }) <= 1 && before.current !== undefined) {
        client.setQueryData(key, before.current);
      }
    },
    onSettled: () =>
      afterLastMutation(client, mutationKey, () => {
        before.current = undefined;
        refresh(client, key);
      }),
  });
}

/**
 * Deletes one sub-item of a to-do: `subItems` is its whole list without it. The sub-item leaves at once and the rest
 * keep their ticks (a to-do whose sub-items left are all ticked shows ticked, as the server makes it). A failure is
 * reported here; when no other change of a sub-item list is waiting the day from before comes back. The day reloads
 * once the last of them is over.
 */
export function useDeleteSubItem(date: string) {
  const client = useQueryClient();
  const toast = useToast();
  const key = queryKeys.day(date);
  // Shared with the order saves, so neither puts back a day the other has changed since.
  const mutationKey = ['day', 'sub-order', date];
  const before = useRef<DayView | undefined>(undefined);
  return useMutation({
    ...queueable('checklist.deleteSubItem', dayScope(date)),
    mutationKey,
    mutationFn: todoFns.deleteSubItem,
    onMutate: async ({ item, subItems }) => {
      const { previous } = await changeCache<DayView>(client, key, (day) => ({
        ...day,
        items: day.items.map((other) => {
          if (other.id !== item.id) return other;
          const subs = keepSubItemTicks(other.subItems ?? [], subItems);
          return { ...other, subItems: subs, done: subs.length > 0 ? subs.every((sub) => sub.done) : other.done };
        }),
      }));
      before.current ??= previous;
    },
    onSuccess: () => toast(tr(messages).subItemDeleted),
    onError: async () => {
      toast(tr(messages).deleteSubItemFailed, 'error');
      await Promise.resolve();
      if (client.isMutating({ mutationKey }) <= 1 && before.current !== undefined) {
        client.setQueryData(key, before.current);
      }
    },
    onSettled: () =>
      afterLastMutation(client, mutationKey, () => {
        before.current = undefined;
        refresh(client, key);
        void client.invalidateQueries({ queryKey: ['home'] });
      }),
  });
}
