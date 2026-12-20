import type {
  CategoryCreate,
  CategoryPatch,
  CategoryView,
  TagCreate,
  TagPatch,
  TagView,
  TransactionCreate,
  TransactionPatch,
  TransactionView,
  TransferCreate,
} from '@magnetary/shared';
import { api, ApiError } from '../../lib/api';
import { tr } from '../../lib/i18n';
import { defineOfflineMutation } from '../types';
import { messages } from './messages';

// The changes of this module that offline mode may queue. A hook uses the same function as its `mutationFn`, so a
// change queued before a restart is sent from here. Every create carries the client id its sheet made.

export type CategoryCreateWithId = CategoryCreate & { id: string };
export type TagCreateWithId = TagCreate & { id: string };
export type TransferWithId = TransferCreate & { id: string };

export const createTransactionFn = (body: TransactionCreate) =>
  api<TransactionView>('/api/money/transactions', { method: 'POST', body });

export const patchTransactionFn = ({ id, patch }: { id: string; patch: TransactionPatch }) =>
  api<TransactionView>(`/api/money/transactions/${id}`, { method: 'PATCH', body: patch });

/** Deleting a transfer removes both sides. A transaction that is already gone counts as deleted. */
export const deleteTransactionFn = async (id: string) => {
  try {
    await api<void>(`/api/money/transactions/${id}`, { method: 'DELETE' });
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
  }
};

export const createTransferFn = (body: TransferWithId) =>
  api<unknown>('/api/money/transfers', { method: 'POST', body });

export const createCategoryFn = (body: CategoryCreateWithId) =>
  api<CategoryView>('/api/money/categories', { method: 'POST', body });

export const updateCategoryFn = ({ id, patch }: { id: string; patch: CategoryPatch }) =>
  api<CategoryView>(`/api/money/categories/${id}`, { method: 'PATCH', body: patch });

export const createTagFn = (body: TagCreateWithId) => api<TagView>('/api/money/tags', { method: 'POST', body });

export const renameTagFn = ({ id, patch }: { id: string; patch: TagPatch }) =>
  api<TagView>(`/api/money/tags/${id}`, { method: 'PATCH', body: patch });

export const moneyOffline = {
  'money.createTransaction': defineOfflineMutation({
    fn: createTransactionFn,
    describe: (body: TransactionCreate) =>
      body.kind === 'expense' ? tr(messages).expenseChange(body.amount) : tr(messages).incomeChange(body.amount),
  }),
  'money.patchTransaction': defineOfflineMutation({
    fn: patchTransactionFn,
    describe: ({ patch }: { id: string; patch: TransactionPatch }) => tr(messages).editTransactionChange(patch.amount),
  }),
  'money.deleteTransaction': defineOfflineMutation({
    fn: deleteTransactionFn,
    describe: (_id: string) => tr(messages).deleteTransactionChange,
  }),
  'money.createTransfer': defineOfflineMutation({
    fn: createTransferFn,
    describe: (body: TransferWithId) => tr(messages).transferChange(body.amountOut),
  }),
  'money.createCategory': defineOfflineMutation({
    fn: createCategoryFn,
    describe: (body: CategoryCreateWithId) => tr(messages).newCategoryChange(body.name),
  }),
  'money.updateCategory': defineOfflineMutation({
    fn: updateCategoryFn,
    describe: ({ patch }: { id: string; patch: CategoryPatch }) => tr(messages).editCategoryChange(patch.name),
  }),
  'money.createTag': defineOfflineMutation({
    fn: createTagFn,
    describe: (body: TagCreateWithId) => tr(messages).newTagChange(body.name),
  }),
  'money.renameTag': defineOfflineMutation({
    fn: renameTagFn,
    describe: ({ patch }: { id: string; patch: TagPatch }) => tr(messages).renameTagChange(patch.name),
  }),
};
