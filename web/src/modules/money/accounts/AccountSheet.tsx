import { CURRENCIES, type AccountCreate, type Currency } from '@board/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../../components/BottomSheet';
import {
  SaveAlert,
  SelectField,
  Segmented,
  SubmitButton,
  TextField,
} from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { useCurrency } from '../../../lib/currency';
import { parseSignedAmountInput } from '../../../lib/moneyInput';
import { useFormErrors } from '../../../lib/useFormErrors';
import { useCreateAccount } from './hooks';

type AccountSheetProps = { open: boolean; onClose: () => void };

/** Opens a bank account or a cash purse. */
export function AccountSheet({ open, onClose }: AccountSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title="New account">
      <AccountForm onCreated={onClose} />
    </BottomSheet>
  );
}

const TYPES = [
  { value: 'bank', label: 'Bank' },
  { value: 'cash', label: 'Cash' },
];
const CURRENCY_OPTIONS = CURRENCIES.map((code) => ({ value: code, label: code }));
const FIELDS = ['name', 'openingBalance'];

function AccountForm({ onCreated }: { onCreated: () => void }) {
  const { currency: displayCurrency } = useCurrency();
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountCreate['type']>('bank');
  const [currency, setCurrency] = useState<Currency>(displayCurrency);
  const [balance, setBalance] = useState('');
  const create = useCreateAccount();
  const errors = useFormErrors(create, FIELDS);
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const trimmed = name.trim();
    const openingBalance = balance.trim() === '' ? '0.00' : parseSignedAmountInput(balance);
    const found: Record<string, string> = {};
    if (trimmed === '') found.name = 'Enter a name.';
    else if (trimmed.length > 60) found.name = 'Use 60 characters or fewer.';
    if (openingBalance === null) found.openingBalance = 'Enter an amount like 1500.00.';
    if (!errors.check(found) || openingBalance === null) return;

    sending.current = true;
    create.mutate(
      { name: trimmed, type, currency, openingBalance },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast('Account added');
          onCreated();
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
      />
      <TextField
        label="Opening balance"
        value={balance}
        onChange={(value) => {
          setBalance(value);
          errors.changed('openingBalance');
        }}
        error={errors.fieldError('openingBalance')}
        placeholder="0.00"
        numeric
      />
      <SubmitButton pending={create.isPending} label="Add account" pendingLabel="Adding account…" />
      <SaveAlert message={errors.general} />
    </form>
  );
}
