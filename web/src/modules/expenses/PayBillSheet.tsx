import { formatMoney, fromMinor, monthOf, type AccountView, type MonthBillView } from '@magnetary/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { SaveAlert, SelectField, SubmitButton, TextField } from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { accountLabel, formatDay } from '../../lib/format';
import { AMOUNT_MESSAGE, parseAmountInput } from '../../lib/moneyInput';
import { useAccounts } from '../money/public';
import { usePayBill } from './hooks';
import { LAST_ACCOUNT_KEY, readStorage, writeStorage } from '../../lib/storage';
import { LoadError } from '../../components/parts';
import { useToday } from '../../lib/useToday';

type PayBillSheetProps = {
  /** The bill being paid; null keeps the sheet closed. */
  bill: MonthBillView | null;
  month: string;
  onClose: () => void;
};

/** The short confirm a ticked bill opens: which account it was paid from and how much left it. */
export function PayBillSheet({ bill, month, onClose }: PayBillSheetProps) {
  return (
    <BottomSheet open={bill !== null} onClose={onClose} title={bill?.name ?? ''}>
      {bill && <PayBillBody bill={bill} month={month} onPaid={onClose} />}
    </BottomSheet>
  );
}

type PayBillBodyProps = { bill: MonthBillView; month: string; onPaid: () => void };

function PayBillBody({ bill, month, onPaid }: PayBillBodyProps) {
  const accounts = useAccounts();

  return (
    <>
      <p className="num text-base text-ink/72">
        {bill.amountMinor === null ? 'The amount varies' : formatMoney(bill.amountMinor, bill.currency)}, due{' '}
        {formatDay(bill.dueDate)}
      </p>
      <div className="mt-5">
        {accounts.data === undefined ? (
          accounts.isError ? (
            <LoadError
              message="Couldn’t load your accounts."
              onRetry={() => void accounts.refetch()}
              retrying={accounts.isFetching}
            />
          ) : (
            <p className="text-base text-ink/72">Loading your accounts…</p>
          )
        ) : accounts.data.length === 0 ? (
          <p className="text-base text-ink">Add an account in Accounts first.</p>
        ) : (
          <PayForm bill={bill} month={month} accounts={accounts.data} onPaid={onPaid} />
        )}
      </div>
    </>
  );
}

/** The bill's own account, else the one used last, else the first. */
function startingAccount(bill: MonthBillView, accounts: AccountView[]): AccountView {
  const preferred = [bill.accountId, readStorage(LAST_ACCOUNT_KEY)];
  for (const id of preferred) {
    const account = accounts.find((candidate) => candidate.id === id);
    if (account) return account;
  }
  return accounts[0]!;
}

/**
 * The bill amount when the account is in the bill's currency; blank otherwise, so the server converts it. Blank too
 * when the bill has no amount: it is typed here.
 */
function amountFor(bill: MonthBillView, account: AccountView): string {
  return account.currency === bill.currency && bill.amountMinor !== null ? fromMinor(bill.amountMinor) : '';
}

const PAY_ERRORS: Record<string, string> = {
  already_paid: 'This bill is already marked paid.',
  amount_required: 'Enter the amount paid.',
  rates_missing: 'Exchange rates aren’t loaded yet. Enter the amount yourself.',
  not_found: 'This bill isn’t on this month’s list any more.',
  account_archived: 'That account is archived. Pick another.',
};

function payErrorMessage(error: Error): string {
  return (error instanceof ApiError && PAY_ERRORS[error.code]) || 'Couldn’t mark it paid. Try again.';
}

/** The expense is dated today, or on the due day once the bill's month has ended, and converted at that day's rate. */
function convertedAt(bill: MonthBillView, today: string): string {
  return monthOf(bill.dueDate) < monthOf(today)
    ? `Converted at the rate on ${formatDay(bill.dueDate)}`
    : 'Converted at today’s rate';
}

type PayFormProps = {
  bill: MonthBillView;
  month: string;
  accounts: AccountView[];
  onPaid: () => void;
};

function PayForm({ bill, month, accounts, onPaid }: PayFormProps) {
  const [account, setAccount] = useState(() => startingAccount(bill, accounts));
  const [amount, setAmount] = useState(() => amountFor(bill, account));
  const [amountError, setAmountError] = useState<string | null>(null);
  const pay = usePayBill(month);
  const today = useToday().date;
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

  function pickAccount(id: string) {
    const next = accounts.find((candidate) => candidate.id === id);
    if (!next) return;
    setAccount(next);
    setAmount(amountFor(bill, next));
    setAmountError(null);
    pay.reset();
  }

  function typeAmount(value: string) {
    setAmount(value);
    setAmountError(null);
    pay.reset();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    let typed: string | undefined;
    if (amount.trim() === '' && bill.amountMinor === null) {
      setAmountError('Enter the amount paid.');
      return;
    }
    if (amount.trim() !== '') {
      const parsed = parseAmountInput(amount);
      if (parsed === null) {
        setAmountError(AMOUNT_MESSAGE);
        return;
      }
      typed = parsed;
    }
    sending.current = true;
    pay.mutate(
      { bill, accountId: account.id, amount: typed },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          writeStorage(LAST_ACCOUNT_KEY, account.id);
          toast('Marked paid');
          onPaid();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <SelectField
        label="Paid from"
        value={account.id}
        onChange={pickAccount}
        options={accounts.map((option) => ({ value: option.id, label: accountLabel(option) }))}
      />
      <TextField
        label={`Amount in ${account.currency}`}
        value={amount}
        onChange={typeAmount}
        error={amountError}
        inputMode="decimal"
        placeholder={
          account.currency === bill.currency || bill.amountMinor === null ? undefined : convertedAt(bill, today)
        }
        numeric
      />
      <SubmitButton pending={pay.isPending} label="Mark paid" pendingLabel="Marking paid…" />
      <SaveAlert message={pay.isError ? payErrorMessage(pay.error) : null} />
    </form>
  );
}
