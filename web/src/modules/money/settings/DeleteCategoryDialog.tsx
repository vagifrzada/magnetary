import type { CategoryView } from '@magnetary/shared';
import { useState } from 'react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { SelectField } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { OFFLINE_ERROR } from '../../../lib/sheetErrors';
import { useCategoryUsage, useDeleteCategory } from './hooks';

type DeleteCategoryDialogProps = {
  /** The archived category to delete, or null when closed. */
  category: CategoryView | null;
  /** Every category, to pick where its transactions and bills go. */
  categories: CategoryView[];
  onClose: () => void;
};

/** "1 transaction and 2 bills", leaving out whichever is none. */
function usageText(transactions: number, bills: number): string {
  const parts = [];
  if (transactions > 0) parts.push(`${transactions} ${transactions === 1 ? 'transaction' : 'transactions'}`);
  if (bills > 0) parts.push(`${bills} ${bills === 1 ? 'bill' : 'bills'}`);
  return parts.join(' and ');
}

function deleteError(error: unknown): string {
  if (error instanceof ApiError && error.status === 0) return OFFLINE_ERROR;
  if (error instanceof ApiError && error.status === 409) return 'Something new uses this category. Try again.';
  return 'Couldn’t delete the category. Try again.';
}

/**
 * Confirms deleting an archived category. When transactions or bills still use it, it asks which active category of
 * the same kind they move to first.
 */
export function DeleteCategoryDialog({ category, categories, onClose }: DeleteCategoryDialogProps) {
  const usage = useCategoryUsage(category?.id ?? null);
  const remove = useDeleteCategory();
  const toast = useToast();
  const [moveTo, setMoveTo] = useState('');

  const targets = category
    ? categories.filter((other) => other.kind === category.kind && !other.archived && other.id !== category.id)
    : [];
  const used = usage.data ? usage.data.transactions + usage.data.bills > 0 : false;
  const name = category?.name ?? '';

  let message: string;
  if (usage.isError) message = `Couldn’t check what uses ${name}.`;
  else if (!usage.data) message = `Checking what uses ${name}…`;
  else if (!used) message = `${name} will be deleted for good. Are you sure?`;
  else if (targets.length === 0)
    message = `${name} is used by ${usageText(usage.data.transactions, usage.data.bills)}. Add another ${category?.kind} category to move them to, then delete it.`;
  else
    message = `${name} is used by ${usageText(usage.data.transactions, usage.data.bills)}. They move to the category you pick, then ${name} is deleted for good.`;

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
          toast('Category deleted');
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
      title={`Delete ${name}?`}
      message={message}
      confirmLabel="Delete category"
      pendingLabel="Deleting…"
      pending={remove.isPending}
      confirmDisabled={!usage.data || (used && moveTo === '')}
      error={remove.isError ? deleteError(remove.error) : null}
      onConfirm={confirm}
      onCancel={close}
    >
      {used && targets.length > 0 && (
        <SelectField
          label="Move them to"
          value={moveTo}
          onChange={setMoveTo}
          options={[
            { value: '', label: 'Pick a category' },
            ...targets.map((target) => ({ value: target.id, label: target.name })),
          ]}
        />
      )}
    </ConfirmDialog>
  );
}
