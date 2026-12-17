import { CURRENCIES, type AccountCreate, type Currency } from '@magnetary/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../../components/BottomSheet';
import { SaveAlert, SelectField, Segmented, SubmitButton, TextField } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { useCurrency } from '../../../lib/currency';
import { useT } from '../../../lib/i18n';
import { parseSignedAmountInput } from '../../../lib/moneyInput';
import { useFormErrors } from '../../../lib/useFormErrors';
import { useCreateAccount } from './hooks';
import { messages } from './messages';

type AccountSheetProps = { open: boolean; onClose: () => void };

/** Opens a bank account or a cash purse. */
export function AccountSheet({ open, onClose }: AccountSheetProps) {
  const t = useT(messages);
  return (
    <BottomSheet open={open} onClose={onClose} title={t.newAccount}>
      <AccountForm onCreated={onClose} />
    </BottomSheet>
  );
}

const CURRENCY_OPTIONS = CURRENCIES.map((code) => ({ value: code, label: code }));
const FIELDS = ['name', 'openingBalance'];

function AccountForm({ onCreated }: { onCreated: () => void }) {
  const t = useT(messages);
  const types = [
    { value: 'bank', label: t.typeOptionBank },
    { value: 'cash', label: t.typeOptionCash },
  ];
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
    if (trimmed === '') found.name = t.enterName;
    else if (trimmed.length > 60) found.name = t.nameTooLong;
    if (openingBalance === null) found.openingBalance = t.openingBalanceInvalid;
    if (!errors.check(found) || openingBalance === null) return;

    sending.current = true;
    create.mutate(
      { name: trimmed, type, currency, openingBalance },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast(t.accountAdded);
          onCreated();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <TextField
        label={t.name}
        value={name}
        onChange={(value) => {
          setName(value);
          errors.changed('name');
        }}
        error={errors.fieldError('name')}
      />
      <Segmented
        legend={t.type}
        value={type}
        onChange={(value) => setType(value as AccountCreate['type'])}
        options={types}
      />
      <SelectField
        label={t.currency}
        value={currency}
        onChange={(value) => setCurrency(value as Currency)}
        options={CURRENCY_OPTIONS}
      />
      <TextField
        label={t.openingBalance}
        value={balance}
        onChange={(value) => {
          setBalance(value);
          errors.changed('openingBalance');
        }}
        error={errors.fieldError('openingBalance')}
        placeholder="0.00"
        numeric
      />
      <SubmitButton pending={create.isPending} label={t.addAccount} pendingLabel={t.addingAccount} />
      <SaveAlert message={errors.general} />
    </form>
  );
}
