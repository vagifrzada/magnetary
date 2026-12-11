import { formatMoney, toMinor, type AccountView } from '@board/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../../components/BottomSheet';
import { SaveAlert, SubmitButton, TextField } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { parseSignedAmountInput } from '../../../lib/moneyInput';
import { bakuDate } from '../../../lib/today';
import { useFormErrors } from '../../../lib/useFormErrors';
import { useSetBalance } from './hooks';

type SetBalanceSheetProps = {
  /** The account to correct; null keeps the sheet closed. */
  account: AccountView | null;
  onClose: () => void;
};

/** Says what the account really holds. The difference is booked as Unrecorded, so nothing is lost. */
export function SetBalanceSheet({ account, onClose }: SetBalanceSheetProps) {
  return (
    <BottomSheet open={account !== null} onClose={onClose} title="Set balance">
      {account && <SetBalanceForm account={account} onSaved={onClose} />}
    </BottomSheet>
  );
}

/** What saving would record, in words: 'Records −50.00 ₼ as Unrecorded' or 'Balance already matches'. */
function previewFor(account: AccountView, typed: string): string | null {
  const target = parseSignedAmountInput(typed);
  if (target === null) return null;
  const difference = toMinor(target) - account.balanceMinor;
  if (difference === 0) return 'Balance already matches';
  const sign = difference < 0 ? '−' : '+';
  return `Records ${sign}${formatMoney(Math.abs(difference), account.currency)} as Unrecorded`;
}

const FIELDS = ['balance'];
const KNOWN = {
  account_archived: { message: 'This account is archived.' },
  not_found: { message: 'That account no longer exists.' },
};

function SetBalanceForm({ account, onSaved }: { account: AccountView; onSaved: () => void }) {
  const [typed, setTyped] = useState('');
  const save = useSetBalance(account.id);
  const errors = useFormErrors(save, FIELDS, KNOWN);
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  const preview = previewFor(account, typed);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const balance = parseSignedAmountInput(typed);
    if (balance === null) {
      errors.check({ balance: 'Enter an amount like 1450.00.' });
      return;
    }
    errors.check({});

    sending.current = true;
    save.mutate(
      { balance, date: bakuDate() },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast('Balance set');
          onSaved();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div>
        <p className="text-base font-medium text-ink">{account.name}</p>
        <p className="mt-0.5 text-sm text-ink/72">
          Current balance{' '}
          <span className="num text-ink">
            {formatMoney(account.balanceMinor, account.currency)}
          </span>
        </p>
      </div>
      <TextField
        label="Real balance"
        value={typed}
        onChange={(value) => {
          setTyped(value);
          errors.changed('balance');
        }}
        error={errors.fieldError('balance')}
        numeric
      />
      <p aria-live="polite" className="num min-h-5 text-sm text-ink">
        {preview}
      </p>
      <SubmitButton pending={save.isPending} label="Set balance" pendingLabel="Setting balance…" />
      <SaveAlert message={errors.general} />
    </form>
  );
}
