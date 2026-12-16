import type { AccountView } from '@magnetary/shared';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { tr, useT } from '../../../lib/i18n';
import { offlineError } from '../../../lib/sheetErrors';
import { useDeleteAccount } from './hooks';
import { messages } from './messages';

type DeleteAccountDialogProps = {
  /** The account to delete, or null when closed. */
  account: AccountView | null;
  onClose: () => void;
  /** Runs after the account is gone, before the dialog closes. */
  onDeleted?: () => void;
};

function deleteError(error: unknown): string {
  if (error instanceof ApiError && error.status === 0) return offlineError();
  return tr(messages).deleteFailed;
}

/** Confirms deleting a bank or cash account with every transaction on it. */
export function DeleteAccountDialog({ account, onClose, onDeleted }: DeleteAccountDialogProps) {
  const t = useT(messages);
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
        toast(t.accountDeleted);
        remove.reset();
        onDeleted?.();
        onClose();
      },
    });
  }

  return (
    <ConfirmDialog
      open={account !== null}
      title={t.deleteTitle(name)}
      message={t.deleteMessage(name)}
      confirmLabel={t.deleteConfirm}
      pendingLabel={t.deleting}
      pending={remove.isPending}
      error={remove.isError ? deleteError(remove.error) : null}
      onConfirm={confirm}
      onCancel={close}
    />
  );
}
