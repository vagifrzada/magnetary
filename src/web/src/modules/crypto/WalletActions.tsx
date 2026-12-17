import type { WalletView } from '@magnetary/shared';
import { useRef, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { SaveAlert, SubmitButton, TextField } from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { offlineError } from '../../lib/sheetErrors';
import { useFormErrors } from '../../lib/useFormErrors';
import { useDeleteWallet, usePatchWallet } from './hooks';
import { secretError, useWalletLabel } from './labelGuard';
import { messages } from './messages';

/** Renames a wallet; shared by the wallet's page and its card on the Accounts page. */
export function RenameSheet({ wallet, open, onClose }: { wallet: WalletView; open: boolean; onClose: () => void }) {
  const t = useT(messages);
  return (
    <BottomSheet open={open} onClose={onClose} title={t.renameWallet}>
      <RenameForm wallet={wallet} onRenamed={onClose} />
    </BottomSheet>
  );
}

function RenameForm({ wallet, onRenamed }: { wallet: WalletView; onRenamed: () => void }) {
  const t = useT(messages);
  const { label, refused, change: changeLabel } = useWalletLabel(wallet.label);
  const patch = usePatchWallet();
  const errors = useFormErrors(patch, ['label']);
  const toast = useToast();
  const sending = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || refused) return;
    const trimmed = label.trim();
    const found: Record<string, string> = {};
    if (trimmed === '') found.label = t.enterName;
    else if (trimmed.length > 60) found.label = t.nameTooLong;
    if (!errors.check(found)) return;
    if (trimmed === wallet.label) {
      onRenamed();
      return;
    }

    sending.current = true;
    patch.mutate(
      { id: wallet.id, patch: { label: trimmed } },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast(t.walletRenamed);
          onRenamed();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <TextField
        label={t.label}
        value={label}
        onChange={(value) => {
          changeLabel(value);
          errors.changed('label');
        }}
        error={refused ? secretError() : errors.fieldError('label')}
      />
      <SubmitButton pending={patch.isPending} disabled={refused} label={t.save} pendingLabel={t.saving} />
      <SaveAlert message={errors.general} />
    </form>
  );
}

/**
 * Asks, then deletes the wallet; everything about it comes from the chain, so adding it again restores it. Shared by
 * the wallet's page (which leaves for Accounts afterwards) and its card. `onDeleted` runs after the toast.
 */
export function DeleteWalletDialog({
  wallet,
  open,
  onClose,
  onDeleted,
}: {
  wallet: WalletView;
  open: boolean;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const t = useT(messages);
  const toast = useToast();
  const remove = useDeleteWallet();

  function close() {
    if (remove.isPending) return;
    remove.reset();
    onClose();
  }

  function confirm() {
    remove.mutate(wallet.id, {
      onSuccess: () => {
        toast(t.walletDeleted);
        onDeleted?.();
      },
    });
  }

  const failure = remove.error instanceof ApiError && remove.error.status === 0 ? offlineError() : t.deleteFailed;

  return (
    <ConfirmDialog
      open={open}
      title={t.deleteTitle(wallet.label)}
      message={t.deleteMessage}
      confirmLabel={t.deleteConfirm}
      pendingLabel={t.deleting}
      pending={remove.isPending}
      error={remove.isError ? failure : null}
      onConfirm={confirm}
      onCancel={close}
    />
  );
}
