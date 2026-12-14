import type { AccountView } from '@magnetary/shared';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { OFFLINE_ERROR } from '../../../lib/sheetErrors';
import { useDeleteAccount } from './hooks';

type DeleteAccountDialogProps = {
  /** The account to delete, or null when closed. */
  account: AccountView | null;
  onClose: () => void;
  /** Runs after the account is gone, before the dialog closes. */
  onDeleted?: () => void;
};

function deleteError(error: unknown): string {
  if (error instanceof ApiError && error.status === 0) return OFFLINE_ERROR;
  return 'Couldn’t delete the account. Try again.';
}

/** Confirms deleting a bank or cash account with every transaction on it. */
export function DeleteAccountDialog({ account, onClose, onDeleted }: DeleteAccountDialogProps) {
  const remove = useDeleteAccount();
  const toast = useToast();
  const name = account?.name ?? '';

  function close() {
    if (remove.isPending) return;
    remove.reset();
    onClose();
  }

  function confirm() {
    if (!account) return;
    remove.mutate(account.id, {
      onSuccess: () => {
        toast('Account deleted');
        remove.reset();
        onDeleted?.();
        onClose();
      },
    });
  }

  return (
    <ConfirmDialog
      open={account !== null}
      title={`Delete ${name}?`}
      message={`${name} and every transaction on it will be deleted for good. Transfers with your other accounts stay on their side as corrections, so their balances don’t change.`}
      confirmLabel="Delete account"
      pendingLabel="Deleting…"
      pending={remove.isPending}
      error={remove.isError ? deleteError(remove.error) : null}
      onConfirm={confirm}
      onCancel={close}
    />
  );
}
