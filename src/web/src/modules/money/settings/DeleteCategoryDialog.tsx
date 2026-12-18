import { categoryCovers, type CategoryView } from '@magnetary/shared';
import { useState } from 'react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { SelectField } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { tr, useT } from '../../../lib/i18n';
import { offlineError } from '../../../lib/sheetErrors';
import { useCategoryUsage, useDeleteCategory } from './hooks';
import { messages } from './messages';

type DeleteCategoryDialogProps = {
  /** The archived category to delete, or null when closed. */
  category: CategoryView | null;
  /** Every category, to pick where its transactions and bills go. */
  categories: CategoryView[];
  onClose: () => void;
};

function deleteError(error: unknown): string {
  if (error instanceof ApiError && error.status === 0) return offlineError();
  if (error instanceof ApiError && error.status === 409) return tr(messages).usedSince;
  return tr(messages).deleteFailed;
}

/**
 * Confirms deleting an archived category. When transactions or bills still use it, it asks which active category of
 * the same kind they move to first.
 */
export function DeleteCategoryDialog({ category, categories, onClose }: DeleteCategoryDialogProps) {
  const t = useT(messages);
  const usage = useCategoryUsage(category?.id ?? null);
  const remove = useDeleteCategory();
  const toast = useToast();
  const [moveTo, setMoveTo] = useState('');

  const targets = category
    ? categories.filter(
        (other) => categoryCovers(other.kind, category.kind) && !other.archived && other.id !== category.id,
      )
    : [];
  const used = usage.data ? usage.data.transactions + usage.data.bills > 0 : false;
  const name = category?.name ?? '';

  let message: string;
  if (usage.isError) message = t.checkFailed(name);
  else if (!usage.data) message = t.checking(name);
  else if (!used) message = t.unused(name);
  else {
    const what = t.transactionsAndBills(usage.data.transactions, usage.data.bills);
    message = targets.length === 0 ? t.needsTarget(name, what, category?.kind ?? '') : t.willMove(name, what);
  }

  function close() {
    if (remove.isPending) return;
    remove.reset();
    setMoveTo('');
    onClose();
  }

  function confirm() {
    if (!category) return;
    remove.mutate(
      { id: category.id, moveTo: used ? moveTo : null },
      {
        onSuccess: () => {
          toast(t.categoryDeleted);
          setMoveTo('');
          remove.reset();
          onClose();
        },
      },
    );
  }

  return (
    <ConfirmDialog
      open={category !== null}
      title={t.deleteTitle(name)}
      message={message}
      confirmLabel={t.deleteConfirm}
      pendingLabel={t.deleting}
      pending={remove.isPending}
      confirmDisabled={!usage.data || (used && moveTo === '')}
      error={remove.isError ? deleteError(remove.error) : null}
      onConfirm={confirm}
      onCancel={close}
    >
      {used && targets.length > 0 && (
        <SelectField
          label={t.moveThemTo}
          value={moveTo}
          onChange={setMoveTo}
          options={[
            { value: '', label: t.pickCategory },
            ...targets.map((target) => ({ value: target.id, label: target.name })),
          ]}
        />
      )}
    </ConfirmDialog>
  );
}
