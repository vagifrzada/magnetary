import {
  formatMoney,
  fromMinor,
  parseMoneyInput,
  type AccountView,
  type ChecklistItem,
} from '@board/shared';
import { useId, useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { formatDay } from '../../lib/format';
import { useAccounts, usePayBill } from '../../lib/queries';
import { LAST_ACCOUNT_KEY, readStorage, writeStorage } from '../../lib/storage';
import { LoadError } from './parts';

type PayBillSheetProps = {
  /** The bill being paid; null keeps the sheet closed. */
  bill: ChecklistItem | null;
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

type PayBillBodyProps = { bill: ChecklistItem; month: string; onPaid: () => void };

function PayBillBody({ bill, month, onPaid }: PayBillBodyProps) {
  const accounts = useAccounts();

  return (
    <>
      <p className="num text-base text-ink/65">
        {formatMoney(bill.amountMinor, bill.currency)}, due {formatDay(bill.dueDate)}
      </p>
      <div className="mt-5">
        {accounts.data === undefined ? (
          accounts.isError ? (
            <LoadError
              message="Couldn't load your accounts."
              onRetry={() => void accounts.refetch()}
              retrying={accounts.isFetching}
            />
          ) : (
            <p className="text-base text-ink/65">Loading your accounts…</p>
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
function startingAccount(bill: ChecklistItem, accounts: AccountView[]): AccountView {
  const preferred = [bill.accountId, readStorage(LAST_ACCOUNT_KEY)];
  for (const id of preferred) {
    const account = accounts.find((candidate) => candidate.id === id);
    if (account) return account;
  }
  return accounts[0]!;
}

/** The bill amount when the account is in the bill's currency; blank otherwise, so the server converts it. */
function amountFor(bill: ChecklistItem, account: AccountView): string {
  return account.currency === bill.currency ? fromMinor(bill.amountMinor) : '';
}

/** 'Cash (AZN)', but just 'Kapital USD' when the name already says the currency. */
export function accountLabel(account: AccountView): string {
  return new RegExp(`\\b${account.currency}\\b`).test(account.name)
    ? account.name
    : `${account.name} (${account.currency})`;
}

function payErrorMessage(error: Error): string {
  if (error instanceof ApiError && error.code === 'already_paid')
    return 'This bill is already marked paid.';
  if (error instanceof ApiError && error.code === 'rates_missing') {
    return "Exchange rates aren't loaded yet. Enter the amount yourself.";
  }
  return "Couldn't mark it paid. Try again.";
}

const FIELD =
  'mt-1.5 block h-12 w-full rounded-xl border border-caspian/55 bg-surface px-3.5 text-base text-ink placeholder:text-ink/65 focus:border-caspian focus:outline-2 focus:-outline-offset-2 focus:outline-caspian';

type PayFormProps = {
  bill: ChecklistItem;
  month: string;
  accounts: AccountView[];
  onPaid: () => void;
};

function PayForm({ bill, month, accounts, onPaid }: PayFormProps) {
  const [account, setAccount] = useState(() => startingAccount(bill, accounts));
  const [amount, setAmount] = useState(() => amountFor(bill, account));
  const [amountError, setAmountError] = useState<string | null>(null);
  const pay = usePayBill(month);
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  const accountFieldId = useId();
  const amountFieldId = useId();
  const amountErrorId = useId();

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
    if (amount.trim() !== '') {
      const parsed = parseMoneyInput(amount);
      if (parsed === null || !/[1-9]/.test(parsed)) {
        setAmountError('Enter an amount like 12.50.');
        return;
      }
      typed = parsed;
    }
    sending.current = true;
    pay.mutate(
      { billId: bill.billId, accountId: account.id, amount: typed },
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
      <div>
        <label htmlFor={accountFieldId} className="text-sm font-medium text-ink">
          Paid from
        </label>
        <div className="relative">
          <select
            id={accountFieldId}
            value={account.id}
            onChange={(event) => pickAccount(event.target.value)}
            className={`${FIELD} appearance-none pr-10`}
          >
            {accounts.map((option) => (
              <option key={option.id} value={option.id}>
                {accountLabel(option)}
              </option>
            ))}
          </select>
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-caspian"
          >
            <path
              d="m5 8 5 5 5-5"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>
      <div>
        <label htmlFor={amountFieldId} className="text-sm font-medium text-ink">
          Amount in {account.currency}
        </label>
        <input
          id={amountFieldId}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          onChange={(event) => typeAmount(event.target.value)}
          placeholder={account.currency === bill.currency ? undefined : "Converted at today's rate"}
          aria-invalid={amountError ? true : undefined}
          aria-describedby={amountError ? amountErrorId : undefined}
          className={`${FIELD} num`}
        />
        {amountError && (
          <p id={amountErrorId} className="mt-1.5 text-sm text-pomegranate">
            {amountError}
          </p>
        )}
      </div>
      <button
        type="submit"
        disabled={pay.isPending}
        className="mt-2 h-12 rounded-full bg-caspian text-base font-semibold text-surface outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian active:bg-caspian/90 disabled:opacity-60"
      >
        {pay.isPending ? 'Marking paid…' : 'Mark paid'}
      </button>
      {pay.isError && (
        <p role="alert" className="text-sm text-pomegranate">
          {payErrorMessage(pay.error)}
        </p>
      )}
    </form>
  );
}
