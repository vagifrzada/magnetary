import {
  CURRENCIES,
  formatMoney,
  fromMinor,
  toMinor,
  type AccountCreate,
  type AccountPatch,
  type AccountView,
  type Currency,
} from '@magnetary/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../../components/BottomSheet';
import { SaveAlert, SelectField, Segmented, SubmitButton, TextField } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { parseSignedAmountInput } from '../../../lib/moneyInput';
import { useFormErrors } from '../../../lib/useFormErrors';
import { useSaveAccount } from './hooks';

type EditAccountSheetProps = { account: AccountView | null; onClose: () => void };

const TYPES = [
  { value: 'bank', label: 'Bank' },
  { value: 'cash', label: 'Cash' },
];
const CURRENCY_OPTIONS = CURRENCIES.map((code) => ({ value: code, label: code }));
const FIELDS = ['name', 'balance'];
const KNOWN = {
  account_archived: { message: 'This account is archived.' },
  not_found: { message: 'That account no longer exists.' },
};

/** Edits a bank or cash account's name, type, currency and balance. */
export function EditAccountSheet({ account, onClose }: EditAccountSheetProps) {
  return (
    <BottomSheet open={account !== null} onClose={onClose} title="Edit account">
      {account && <EditAccountForm key={account.id} account={account} onSaved={onClose} />}
    </BottomSheet>
  );
}

/** What a new balance would record, in words: 'Records −50.00 ₼ as Unrecorded'; nothing while it is unchanged. */
function previewFor(balanceMinor: number, typed: string, currency: Currency): string | null {
  const target = parseSignedAmountInput(typed);
  if (target === null) return null;
  const difference = toMinor(target) - balanceMinor;
  if (difference === 0) return null;
  const sign = difference < 0 ? '−' : '+';
  return `Records ${sign}${formatMoney(Math.abs(difference), currency)} as Unrecorded`;
}

function EditAccountForm({ account, onSaved }: { account: AccountView; onSaved: () => void }) {
  const [name, setName] = useState(account.name);
  const [type, setType] = useState<AccountCreate['type']>(account.type === 'cash' ? 'cash' : 'bank');
  const [currency, setCurrency] = useState<Currency>(account.currency);
  const [balance, setBalance] = useState(fromMinor(account.balanceMinor));
  const save = useSaveAccount();
  const errors = useFormErrors(save, FIELDS, KNOWN);
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  const preview = previewFor(account.balanceMinor, balance, currency);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const trimmed = name.trim();
    const target = parseSignedAmountInput(balance);
    const found: Record<string, string> = {};
    if (trimmed === '') found.name = 'Enter a name.';
    else if (trimmed.length > 60) found.name = 'Use 60 characters or fewer.';
    if (target === null) found.balance = 'Enter an amount like 1450.00.';
    if (!errors.check(found) || target === null) return;

    // Only what changed, so a save never undoes something changed elsewhere meanwhile.
    const patch: AccountPatch = {};
    if (trimmed !== account.name) patch.name = trimmed;
    if (type !== account.type) patch.type = type;
    if (currency !== account.currency) patch.currency = currency;
    const newBalance = toMinor(target) === account.balanceMinor ? null : target;
    if (Object.keys(patch).length === 0 && newBalance === null) {
      onSaved();
      return;
    }

    sending.current = true;
    save.mutate(
      { id: account.id, patch, balance: newBalance },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast('Account saved');
          onSaved();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <TextField
        label="Name"
        value={name}
        onChange={(value) => {
          setName(value);
          errors.changed('name');
        }}
        error={errors.fieldError('name')}
      />
      <Segmented
        legend="Type"
        value={type}
        onChange={(value) => setType(value as AccountCreate['type'])}
        options={TYPES}
      />
      <SelectField
        label="Currency"
        value={currency}
        onChange={(value) => setCurrency(value as Currency)}
        options={CURRENCY_OPTIONS}
        hint={
          currency !== account.currency
            ? `Every amount on this account keeps its number and becomes ${currency}. Nothing is converted.`
            : undefined
        }
      />
      <div className="flex flex-col gap-1.5">
        <TextField
          label="Balance"
          value={balance}
          onChange={(value) => {
            setBalance(value);
            errors.changed('balance');
          }}
          error={errors.fieldError('balance')}
          numeric
        />
        <p aria-live="polite" className="num min-h-5 text-sm text-ink">
          {preview}
        </p>
      </div>
      <SubmitButton pending={save.isPending} label="Save" pendingLabel="Saving…" />
      <SaveAlert message={errors.general} />
    </form>
  );
}
