import {
  type AccountView,
  type CategoryView,
  type Currency,
  type TransactionCreate,
  type WalletView,
} from '@board/shared';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { BottomSheet } from '../../components/BottomSheet';
import {
  AmountInput,
  Field,
  PRIMARY_BUTTON_CLASS,
  SaveAlert,
  Select,
  TextInput,
} from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { accountLabel } from '../../lib/format';
import { AMOUNT_MESSAGE, parseAmountInput } from '../../lib/moneyInput';
import { newId } from '../../lib/newId';
import { useAccounts, useCategories } from '../../lib/queries';
import { describeSaveError } from '../../lib/sheetErrors';
import { LAST_ACCOUNT_KEY, readStorage, writeStorage } from '../../lib/storage';
import { useFormErrors } from '../../lib/useFormErrors';
import { useToday } from '../../lib/useToday';
import { LoadError } from '../board/parts';
import { walletLabel } from '../crypto/format';
import { useWallets } from '../crypto/hooks';
import { CREATE_ERRORS } from './errors';
import { CategoryChips, OtherCurrency } from './fields';
import { useCreateTransaction } from './hooks';
import { readRecentCategories, rememberCategory } from './remember';

type Kind = TransactionCreate['kind'];

/** Enough for the everyday categories without pushing Save below the fold on a phone. */
const QUICK_CHIPS = 6;

/** The fields a server message can be shown next to; the ones behind "More" open it when they have one. */
const FIELDS = ['amount', 'date', 'note', 'originalAmount'];
const MORE_FIELDS = ['date', 'note', 'originalAmount'];

type QuickAddSheetProps = { open: boolean; onClose: () => void };

/**
 * The most used action in the app: an amount, a category and Save. The account and the day are
 * already filled in, and everything else waits behind "More".
 */
export function QuickAddSheet({ open, onClose }: QuickAddSheetProps) {
  const [kind, setKind] = useState<Kind>('expense');
  // Each opening is a new expense: its form, its choices and its request id start over.
  const [wasOpen, setWasOpen] = useState(open);
  const [opening, setOpening] = useState(0);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setOpening((count) => count + 1);
      setKind('expense');
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={kind === 'expense' ? 'Add expense' : 'Add income'}
    >
      <QuickAddBody key={opening} kind={kind} onKindChange={setKind} onClose={onClose} />
    </BottomSheet>
  );
}

type BodyProps = { kind: Kind; onKindChange: (kind: Kind) => void; onClose: () => void };

/** Waits for the accounts and categories, then shows the form (or says what is missing). */
function QuickAddBody({ kind, onKindChange, onClose }: BodyProps) {
  const accounts = useAccounts();
  const categories = useCategories();
  // Only income can go into a wallet, so the wallets are not asked for while an expense is typed.
  const wallets = useWallets({ enabled: kind === 'income' });

  if (accounts.data === undefined || categories.data === undefined) {
    const failed = accounts.data === undefined ? accounts : categories;
    if (failed.isError) {
      return (
        <LoadError
          message={
            accounts.data === undefined
              ? 'Couldn’t load your accounts.'
              : 'Couldn’t load your categories.'
          }
          onRetry={() => void failed.refetch()}
          retrying={failed.isFetching}
        />
      );
    }
    return (
      <p aria-busy="true" className="py-2 text-base text-ink/65">
        Loading…
      </p>
    );
  }

  if (accounts.data.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 py-2">
        <p className="text-base text-ink">Add an account first.</p>
        <Link
          to="/accounts"
          onClick={onClose}
          className="inline-flex min-h-11 items-center rounded-full bg-caspian px-5 text-base font-semibold text-surface outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian"
        >
          Go to Accounts
        </Link>
      </div>
    );
  }

  return (
    <QuickAddForm
      kind={kind}
      onKindChange={onKindChange}
      accounts={accounts.data}
      wallets={wallets.data?.wallets.filter((wallet) => !wallet.archived) ?? []}
      categories={categories.data}
      onClose={onClose}
    />
  );
}

/** The recent categories first (most recent first), then the rest in their own order. */
function chipsFor(categories: CategoryView[], kind: Kind, recent: string[]): CategoryView[] {
  const ofKind = categories
    .filter((category) => category.kind === kind && !category.archived)
    .sort((a, b) => a.position - b.position);
  const used = recent.flatMap((id) => ofKind.find((category) => category.id === id) ?? []);
  return [...used, ...ofKind.filter((category) => !used.includes(category))];
}

/** The account used last time if it is still there, else the first. */
function startingAccount(accounts: AccountView[]): AccountView {
  const lastId = readStorage(LAST_ACCOUNT_KEY);
  return accounts.find((account) => account.id === lastId) ?? accounts[0]!;
}

/** Where the money goes: an account, or an income-only wallet. */
type Destination = { id: string; label: string; currency: Currency };

/** A wallet's account is always in USD, which is what its income is typed in. */
const WALLET_CURRENCY: Currency = 'USD';

type FormProps = BodyProps & {
  accounts: AccountView[];
  /** The wallets that are not archived. */
  wallets: WalletView[];
  categories: CategoryView[];
};

function QuickAddForm({ kind, onKindChange, accounts, wallets, categories, onClose }: FormProps) {
  const toast = useToast();
  const today = useToday().date;
  const create = useCreateTransaction();
  const [recent] = useState(readRecentCategories);
  // The id belongs to this expense, not to one request, so a retry cannot add it twice.
  const [id, setId] = useState(newId);
  const [accountChoice, setAccountChoice] = useState(() => startingAccount(accounts).id);
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [currency, setCurrency] = useState<Currency | ''>('');
  const [paid, setPaid] = useState('');
  const [amountLeft, setAmountLeft] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const amountInput = useRef<HTMLInputElement>(null);
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

  // Wallets follow the accounts, and only on Income. The chosen one could have been archived while the sheet was
  // open, or be a wallet when the sheet goes back to Expense; the first account stands in then.
  const destinations: Destination[] = [
    ...accounts.map((option) => ({ id: option.id, label: accountLabel(option), currency: option.currency })),
    ...(kind === 'income'
      ? wallets.map((wallet) => ({ id: wallet.id, label: walletLabel(wallet), currency: WALLET_CURRENCY }))
      : []),
  ];
  const account = destinations.find((candidate) => candidate.id === accountChoice) ?? destinations[0]!;
  const moreId = useId();

  useEffect(() => amountInput.current?.focus(), []);

  const errors = useFormErrors(create, FIELDS, CREATE_ERRORS);

  const amountError =
    (attempted || amountLeft) && parseAmountInput(amount) === null
      ? AMOUNT_MESSAGE
      : errors.fieldError('amount');
  const categoryError = attempted && categoryId === null ? 'Pick a category.' : null;
  const dateError = attempted && date === '' ? 'Pick a date.' : errors.fieldError('date');
  const paidError =
    attempted && currency !== '' && parseAmountInput(paid) === null
      ? AMOUNT_MESSAGE
      : errors.fieldError('originalAmount');

  function changeKind(next: Kind) {
    if (next === kind) return;
    onKindChange(next);
    setCategoryId(null);
    create.reset();
  }

  function changeAccount(next: string) {
    setAccountChoice(next);
    const nextCurrency = destinations.find((candidate) => candidate.id === next)?.currency;
    if (currency === nextCurrency) {
      setCurrency('');
      setPaid('');
    }
  }

  function changeCurrency(next: Currency | '') {
    setCurrency(next);
    if (next === '') setPaid('');
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    setAttempted(true);
    const amountValue = parseAmountInput(amount);
    const paidValue = currency === '' ? undefined : parseAmountInput(paid);
    if (amountValue === null) {
      amountInput.current?.focus();
      return;
    }
    if (categoryId === null || date === '' || paidValue === null) return;

    sending.current = true;
    const trimmedNote = note.trim();
    create.mutate(
      {
        id,
        accountId: account.id,
        kind,
        amount: amountValue,
        categoryId,
        date,
        note: trimmedNote || undefined,
        originalAmount: paidValue ?? undefined,
        originalCurrency: paidValue ? currency || undefined : undefined,
      },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          // A wallet only takes income, so it is never the account the next expense starts on.
          if (accounts.some((option) => option.id === account.id)) writeStorage(LAST_ACCOUNT_KEY, account.id);
          rememberCategory(categoryId);
          toast(kind === 'expense' ? 'Expense added' : 'Income added');
          onClose();
        },
        onError: (error) => {
          const { fields } = describeSaveError(error, FIELDS, CREATE_ERRORS);
          // A problem with a field behind "More" must not stay out of sight.
          if (MORE_FIELDS.some((name) => name in fields)) setMoreOpen(true);
          // The server knows this id with other contents: the next save is a new expense.
          if (error instanceof ApiError && error.code === 'id_conflict') {
            setId(newId());
          }
        },
      },
    );
  }

  return (
    <form
      onSubmit={submit}
      onChange={() => sending.current || create.reset()}
      noValidate
      className="flex flex-col gap-4"
    >
      <div
        role="group"
        aria-label="Type"
        className="grid grid-cols-2 rounded-full bg-seaglass p-0.5"
      >
        {(['expense', 'income'] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={kind === option}
            onClick={() => changeKind(option)}
            className="h-11 rounded-full text-base font-medium text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian aria-pressed:bg-caspian aria-pressed:text-surface"
          >
            {option === 'expense' ? 'Expense' : 'Income'}
          </button>
        ))}
      </div>

      <Field label="Amount" error={amountError}>
        {(a11y) => (
          <AmountInput
            {...a11y}
            inputRef={amountInput}
            value={amount}
            onChange={setAmount}
            onBlur={() => setAmountLeft(amount.trim() !== '')}
            currency={account.currency}
          />
        )}
      </Field>

      <CategoryChips
        categories={chipsFor(categories, kind, recent)}
        value={categoryId}
        onChange={setCategoryId}
        error={categoryError}
        emptyMessage="Add a category in Settings first."
        limit={QUICK_CHIPS}
      />

      <Field label={kind === 'expense' ? 'Paid from' : 'Paid into'}>
        {(a11y) => (
          <Select
            {...a11y}
            value={account.id}
            onChange={(event) => changeAccount(event.target.value)}
          >
            {destinations.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <div>
        <button
          type="button"
          aria-expanded={moreOpen}
          aria-controls={moreId}
          onClick={() => setMoreOpen((value) => !value)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full text-base font-medium text-caspian outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian"
        >
          More
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            className={`size-4 transition-transform ${moreOpen ? 'rotate-180' : ''}`}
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
        </button>
        {moreOpen && (
          <div id={moreId} className="mt-3 flex flex-col gap-5">
            <Field label="Date" error={dateError}>
              {(a11y) => (
                <TextInput
                  {...a11y}
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              )}
            </Field>
            <Field label="Note" error={errors.fieldError('note')}>
              {(a11y) => (
                <TextInput
                  {...a11y}
                  type="text"
                  maxLength={500}
                  autoComplete="off"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
            </Field>
            <OtherCurrency
              kind={kind}
              accountCurrency={account.currency}
              currency={currency}
              amount={paid}
              onCurrencyChange={changeCurrency}
              onAmountChange={setPaid}
              amountError={paidError}
            />
          </div>
        )}
      </div>

      {/*
        Save stays in reach at the foot of the sheet while the fields above scroll under it. The
        sheet's bottom padding is covered too, so nothing peeks out below the button.
      */}
      <div className="sticky bottom-0 -mx-5 flex flex-col gap-3 bg-surface px-5 pt-2 after:absolute after:inset-x-0 after:top-full after:h-[calc(1.5rem+env(safe-area-inset-bottom))] after:bg-surface">
        <button type="submit" disabled={create.isPending} className={PRIMARY_BUTTON_CLASS}>
          {create.isPending ? 'Saving…' : 'Save'}
        </button>
        <SaveAlert message={errors.general} />
      </div>
    </form>
  );
}
