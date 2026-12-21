import type { DayItemView, SubItemNode } from '@magnetary/shared';
import { api, ApiError } from '../../lib/api';
import { formatDayHeading } from '../../lib/format';
import { tr } from '../../lib/i18n';
import { noteBase, noteSaved } from '../../offline';
import { defineOfflineMutation, type OfflineMutation } from '../types';
import { messages } from './messages';

/** Where a to-do is reached: a stored one by its id, a preview (not stored yet) by its template item and the day. */
export function itemUrl(item: DayItemView, date: string): string {
  return item.preview
    ? `/api/checklist/days/${date}/template-items/${item.templateItemId}`
    : `/api/checklist/day-items/${item.id}`;
}

export type AddTodoVariables = { date: string; id: string; text: string };
export type TickTodoVariables = { date: string; item: DayItemView; done: boolean; sub?: readonly number[] };
export type TickTileVariables = { id: string; done: boolean; date: string; text: string };
export type EditTodoVariables = {
  date: string;
  item: DayItemView;
  patch: { text?: string; subItems?: SubItemNode[] };
};
export type DeleteTodoVariables = { date: string; item: DayItemView };
export type ReorderTodosVariables = { date: string; ids: string[] };
export type ReorderSubItemsVariables = { date: string; item: DayItemView; subItems: SubItemNode[] };
/** `subItems` is the to-do's whole list without the deleted sub-item, whose text is `text`. */
export type DeleteSubItemVariables = { date: string; item: DayItemView; subItems: SubItemNode[]; text: string };
/** `base` is the day's `noteUpdatedAt` when the save was made (null: no note); `keepalive` lets it outlive the page. */
export type SaveNoteVariables = { date: string; body: string; base: string | null; keepalive?: boolean };

const addTodo = {
  fn: ({ date, id, text }) =>
    api<DayItemView>(`/api/checklist/days/${date}/items`, { method: 'POST', body: { id, text } }),
  describe: ({ text }) => tr(messages).offlineAddTodo(text),
} satisfies OfflineMutation<AddTodoVariables>;

const tickTodo = {
  fn: ({ date, item, done, sub }) =>
    api<DayItemView>(itemUrl(item, date), {
      method: 'PATCH',
      // A sub-item of the to-do goes as its index, a deeper one as its path.
      body: {
        done,
        ...(item.preview ? {} : { on: date }),
        ...(sub === undefined ? {} : { sub: sub.length === 1 ? sub[0] : sub }),
      },
    }),
  describe: ({ item, done }) => tr(messages).offlineTick(item.text, done),
} satisfies OfflineMutation<TickTodoVariables>;

const tickTile = {
  fn: ({ id, done, date }) =>
    api<DayItemView>(`/api/checklist/day-items/${id}`, { method: 'PATCH', body: { done, on: date } }),
  describe: ({ text, done }) => tr(messages).offlineTick(text, done),
} satisfies OfflineMutation<TickTileVariables>;

const editTodo = {
  fn: ({ date, item, patch }) =>
    api<DayItemView>(itemUrl(item, date), { method: 'PATCH', body: item.preview ? patch : { ...patch, on: date } }),
  describe: ({ item }) => tr(messages).offlineEditTodo(item.text),
} satisfies OfflineMutation<EditTodoVariables>;

const deleteTodo = {
  fn: async ({ date, item }) => {
    try {
      await api<void>(itemUrl(item, date), { method: 'DELETE' });
    } catch (error) {
      if (item.preview || !(error instanceof ApiError && error.status === 404)) throw error;
    }
  },
  describe: ({ item }) => tr(messages).offlineDeleteTodo(item.text),
} satisfies OfflineMutation<DeleteTodoVariables>;

const reorderTodos = {
  fn: ({ date, ids }) => api<void>(`/api/checklist/days/${date}/reorder`, { method: 'POST', body: { ids } }),
  describe: ({ date }) => tr(messages).offlineReorderTodos(formatDayHeading(date)),
} satisfies OfflineMutation<ReorderTodosVariables>;

const reorderSubItems = {
  fn: ({ date, item, subItems }) =>
    api<DayItemView>(`/api/checklist/day-items/${item.id}`, { method: 'PATCH', body: { subItems, on: date } }),
  describe: ({ item }) => tr(messages).offlineReorderSubItems(item.text),
} satisfies OfflineMutation<ReorderSubItemsVariables>;

// Through the to-do's own address, so a preview's sub-item is deleted too (the day is stored first).
const deleteSubItem = {
  fn: ({ date, item, subItems }) => editTodo.fn({ date, item, patch: { subItems } }),
  describe: ({ item, text }) => tr(messages).offlineDeleteSubItem(text, item.text),
} satisfies OfflineMutation<DeleteSubItemVariables>;

const saveNote = {
  fn: async ({ date, body, base, keepalive }) => {
    const noteKey = `day:${date}`;
    const sent = noteBase(noteKey, base);
    const answer = await api<{ updatedAt: string | null }>(`/api/checklist/days/${date}/note`, {
      method: 'PUT',
      body: sent === undefined ? { body } : { body, baseUpdatedAt: sent },
      keepalive,
    });
    noteSaved(noteKey, sent, answer.updatedAt);
    return answer;
  },
  describe: ({ date }) => tr(messages).offlineNote(formatDayHeading(date)),
  keep: ({ body }) => body,
} satisfies OfflineMutation<SaveNoteVariables>;

export const checklistOffline = {
  'checklist.addTodo': defineOfflineMutation(addTodo),
  'checklist.tickTodo': defineOfflineMutation(tickTodo),
  'checklist.tickTile': defineOfflineMutation(tickTile),
  'checklist.editTodo': defineOfflineMutation(editTodo),
  'checklist.deleteTodo': defineOfflineMutation(deleteTodo),
  'checklist.reorderTodos': defineOfflineMutation(reorderTodos),
  'checklist.reorderSubItems': defineOfflineMutation(reorderSubItems),
  'checklist.deleteSubItem': defineOfflineMutation(deleteSubItem),
  'checklist.saveNote': defineOfflineMutation(saveNote),
};

/** The hooks call these as their `mutationFn`s, so a change replayed after a restart runs exactly the same code. */
export const todoFns = {
  addTodo: addTodo.fn,
  tickTodo: tickTodo.fn,
  tickTile: tickTile.fn,
  editTodo: editTodo.fn,
  deleteTodo: deleteTodo.fn,
  reorderTodos: reorderTodos.fn,
  reorderSubItems: reorderSubItems.fn,
  deleteSubItem: deleteSubItem.fn,
  saveNote: saveNote.fn,
};
