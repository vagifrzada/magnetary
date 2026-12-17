import { FAMILY_NAMES, WALLET_FAMILIES, containsSecret, normalizeAddress, type WalletFamily } from '@magnetary/shared';
import { useId, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { Field, SaveAlert, Segmented, SubmitButton, TextField, TextInput } from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { tr, useT } from '../../lib/i18n';
import type { KnownErrors } from '../../lib/sheetErrors';
import { useFormErrors } from '../../lib/useFormErrors';
import { useAddWallet } from './hooks';
import { secretError, useWalletLabel } from './labelGuard';
import { messages } from './messages';

type AddWalletSheetProps = { open: boolean; onClose: () => void };

/** Follows a public address on Solana or Ethereum. */
export function AddWalletSheet({ open, onClose }: AddWalletSheetProps) {
  const t = useT(messages);
  return (
    <BottomSheet open={open} onClose={onClose} title={t.addWallet}>
      <AddWalletForm onAdded={onClose} />
    </BottomSheet>
  );
}

const FAMILY_OPTIONS = WALLET_FAMILIES.map((family) => ({ value: family, label: FAMILY_NAMES[family] }));
const FIELDS = ['label', 'address'];
const knownErrors = (): KnownErrors => ({
  wallet_exists: { message: tr(messages).walletExists, field: 'address' },
  looks_like_secret: { message: secretError(), field: 'address' },
});

const isAddress = (value: string) => WALLET_FAMILIES.some((family) => normalizeAddress(family, value) !== null);

function AddWalletForm({ onAdded }: { onAdded: () => void }) {
  const t = useT(messages);
  const { label, refused: labelRefused, change: changeLabel } = useWalletLabel();
  const [family, setFamily] = useState<WalletFamily>('solana');
  const [address, setAddress] = useState('');
  // Why the address field was emptied. It lasts until a valid address is pasted in.
  const [refusedSecret, setRefusedSecret] = useState(false);
  const create = useAddWallet();
  const errors = useFormErrors(create, FIELDS, knownErrors());
  const toast = useToast();
  const helpId = useId();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

  /** Empties the field and keeps the warning up, so the secret is gone from state and the screen. */
  function refuseSecret() {
    errors.changed('address');
    setAddress('');
    setRefusedSecret(true);
  }

  /**
   * A secret anywhere in the value is wiped the moment it is typed or pasted, so it never sits in state, let alone
   * in a request. While the refusal stands only a valid address is taken, so the rest of a phrase typed on after
   * the wipe cannot pile up in the field.
   */
  function changeAddress(value: string) {
    if (containsSecret(value)) {
      refuseSecret();
      return;
    }
    if (refusedSecret && !isAddress(value)) return;
    errors.changed('address');
    setAddress(value);
    setRefusedSecret(false);
  }

  /** What is pasted is tested on its own, so a secret pasted behind an address is caught as it lands. */
  function pasteIntoAddress(event: ClipboardEvent<HTMLInputElement>) {
    if (!containsSecret(event.clipboardData.getData('text'))) return;
    event.preventDefault();
    refuseSecret();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || refusedSecret || labelRefused) return;
    const trimmedLabel = label.trim();
    const trimmedAddress = address.trim();
    const found: Record<string, string> = {};
    if (trimmedLabel === '') found.label = t.enterName;
    else if (trimmedLabel.length > 60) found.label = t.nameTooLong;
    if (trimmedAddress === '') found.address = t.pasteAddress;
    else if (normalizeAddress(family, trimmedAddress) === null) {
      found.address = t.invalidAddress(FAMILY_NAMES[family]);
    }
    if (!errors.check(found)) return;

    sending.current = true;
    create.mutate(
      { label: trimmedLabel, family, address: trimmedAddress },
      {
        onError: (error) => {
          if (error instanceof ApiError && error.code === 'looks_like_secret') refuseSecret();
        },
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast(t.walletAdded);
          onAdded();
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
        error={labelRefused ? secretError() : errors.fieldError('label')}
      />
      <Segmented
        legend={t.network}
        value={family}
        onChange={(value) => {
          setFamily(value as WalletFamily);
          errors.changed('address');
        }}
        options={FAMILY_OPTIONS}
      />
      <div>
        <Field label={t.address} error={refusedSecret ? secretError() : errors.fieldError('address')}>
          {(control) => (
            <TextInput
              {...control}
              aria-describedby={[control['aria-describedby'], helpId].filter(Boolean).join(' ')}
              type="text"
              value={address}
              onChange={(event) => changeAddress(event.target.value)}
              onPaste={pasteIntoAddress}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
          )}
        </Field>
        <p id={helpId} className="mt-1.5 text-sm text-ink/72">
          {t.addressHelp}
        </p>
      </div>
      <SubmitButton
        pending={create.isPending}
        disabled={refusedSecret || labelRefused}
        label={t.save}
        pendingLabel={t.saving}
      />
      <SaveAlert message={errors.general} />
    </form>
  );
}
