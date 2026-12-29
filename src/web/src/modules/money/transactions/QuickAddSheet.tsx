import {
  categoryFits,
  type AccountView,
  type CategoryView,
  type Currency,
  type DraftView,
  type TransactionCreate,
  type WalletView,
} from '@magnetary/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { BottomSheet } from '../../../components/BottomSheet';
import { Field, PRIMARY_BUTTON_CLASS, SaveAlert, Select, TextInput } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { accountLabel } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { useMe, useMeLlm, useSettings } from '../../../lib/me';
import { amountMessage, parseAmountInput } from '../../../lib/moneyInput';
import { newId } from '../../../lib/newId';
import { useWhenQueued } from '../../../offline';
import { useAccounts, useCategories } from '../hooks';
import { describeSaveError } from '../../../lib/sheetErrors';
import { lastAccountKey, readStorage, writeStorage } from '../../../lib/storage';
import { useFormErrors } from '../../../lib/useFormErrors';
import { useToday } from '../../../lib/useToday';
import { LoadError } from '../../../components/parts';
import { useWallets, walletLabel } from '../../crypto/public';
import { createErrors } from './errors';
import { DescribeRow } from './DescribeRow';
import { applyDraft } from './draft';
import {
  AmountHero,
  CATEGORY_COLUMN_CLASS,
  CategoryPicker,
  DateField,
  OtherCurrencySection,
  SHEET_FOOTER_CLASS,
  SHEET_GRID_CLASS,
  TagPicker,
} from './fields';
import { useCreateTransaction } from './hooks';
import { messages } from './messages';
import { readRecentCategories, rememberCategory } from './remember';

export type QuickAddKind = Extract<TransactionCreate['kind'], 'expense' | 'income'>;
type Kind = QuickAddKind;

/** The fields a server message can be shown next to. */
const FIELDS = ['amount', 'date', 'note', 'originalAmount'];

type QuickAddSheetProps = { open: boolean; kind: Kind; onClose: () => void };

/**
 * The most used action in the app: an amount, a category and Save. The account and the day are already filled in,
 * and only the other currency waits behind its own button. On a desktop it is a wide dialog in two columns (the
 * amount and its details on the left, the categories on the right); a phone gets one column in the same order. A
 * category that doesn't exist yet can be made from the search box. Add expense and Add income each open it for their
 * own kind; it never switches between them.
 */
export function QuickAddSheet({ open, kind, onClose }: QuickAddSheetProps) {
  const t = useT(messages);
  // Each opening is a new expense or income: its form, its choices and its request id start over.
  const [wasOpen, setWasOpen] = useState(open);
  const [opening, setOpening] = useState(0);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpening((count) => count + 1);
  }

  return (
    <BottomSheet open={open} onClose={onClose} title={kind === 'expense' ? t.addExpense : t.addIncome} wide>
      <QuickAddBody key={`${kind}-${opening}`} kind={kind} onClose={onClose} />
    </BottomSheet>
  );
}

type BodyProps = { kind: Kind; onClose: () => void };

/** Waits for the accounts and categories, then shows the form (or says what is missing). */
function QuickAddBody({ kind, onClose }: BodyProps) {
  const t = useT(messages);
  const accounts = useAccounts();
  const categories = useCategories();
  // Only income can go into a wallet, so the wallets are not asked for while an expense is typed.
  const wallets = useWallets({ enabled: kind === 'income' });

  if (accounts.data === undefined || categories.data === undefined) {
    const failed = accounts.data === undefined ? accounts : categories;
    if (failed.isError) {
      return (
        <LoadError
          message={accounts.data === undefined ? t.loadAccountsFailed : t.loadCategoriesFailed}
          onRetry={() => void failed.refetch()}
          retrying={failed.isFetching}
        />
      );
    }
    return (
      <p aria-busy="true" className="py-2 text-base text-ink/72">
        {t.loading}
      </p>
    );
  }

  if (accounts.data.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 py-2">
        <p className="text-base text-ink">{t.addAccountFirst}</p>
        <Link
          to="/accounts"
          onClick={onClose}
          className="inline-flex min-h-11 items-center rounded-full bg-teal px-5 text-base font-semibold text-white outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
        >
          {t.goToAccounts}
        </Link>
      </div>
    );
  }

  return (
    <QuickAddForm
      kind={kind}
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
    .filter((category) => categoryFits(category.kind, kind) && !category.archived)
    .sort((a, b) => a.position - b.position);
  const used = recent.flatMap((id) => ofKind.find((category) => category.id === id) ?? []);
  return [...used, ...ofKind.filter((category) => !used.includes(category))];
}

/** The account used last time if it is still there, else the first. */
function startingAccount(accounts: AccountView[], userId: string): AccountView {
  const lastId = readStorage(lastAccountKey(userId));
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

function QuickAddForm({ kind, accounts, wallets, categories, onClose }: FormProps) {
  const t = useT(messages);
  const toast = useToast();
  const userId = useMe().id;
  const today = useToday().date;
  const create = useCreateTransaction();
  const [recent, setRecent] = useState(readRecentCategories);
  // The id belongs to this entry, not to one request, so a retry cannot add it twice.
  const [id, setId] = useState(newId);
  const [accountChoice, setAccountChoice] = useState(() => startingAccount(accounts, userId).id);
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [extraCategoryIds, setExtraCategoryIds] = useState<string[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [otherOpen, setOtherOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [currency, setCurrency] = useState<Currency | ''>('');
  const [paid, setPaid] = useState('');
  const [amountLeft, setAmountLeft] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const amountInput = useRef<HTMLInputElement>(null);
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

  // Wallets follow the accounts, and only for income. The chosen one could have been archived while the sheet was
  // open; the first account stands in then.
  const destinations: Destination[] = [
    ...accounts.map((option) => ({ id: option.id, label: accountLabel(option), currency: option.currency })),
    ...(kind === 'income'
      ? wallets.map((wallet) => ({ id: wallet.id, label: walletLabel(wallet), currency: WALLET_CURRENCY }))
      : []),
  ];
  const account = destinations.find((candidate) => candidate.id === accountChoice) ?? destinations[0]!;
  const llm = useMeLlm();
  const { settings } = useSettings();
  const describe = llm.available && settings.llm.enabled && settings.llm.expenses;

  useEffect(() => amountInput.current?.focus(), []);

  const errors = useFormErrors(create, FIELDS, createErrors());

  const amountError =
    (attempted || amountLeft) && parseAmountInput(amount) === null ? amountMessage() : errors.fieldError('amount');
  const categoryError = attempted && categoryId === null ? t.pickCategory : null;
  const dateError = attempted && date === '' ? t.pickDate : errors.fieldError('date');
  const paidError =
    attempted && currency !== '' && parseAmountInput(paid) === null
      ? amountMessage()
      : errors.fieldError('originalAmount');

  function changeAccount(next: string) {
    setAccountChoice(next);
    const nextCurrency = destinations.find((candidate) => candidate.id === next)?.currency;
    if (currency === nextCurrency) {
      setCurrency('');
      setPaid('');
    }
  }

  // What the form holds right now: a draft answers a second or more after it was asked for, and must not undo what the
  // person changed meanwhile.
  const latest = useRef({ accountId: account.id, currency, destinations });
  latest.current = { accountId: account.id, currency, destinations };

  /** The assistant's draft fills what it understood; every other field stays as the person left it. */
  function takeDraft(draft: DraftView) {
    const now = latest.current;
    const patch = applyDraft({ accountId: now.accountId }, draft, now.destinations);
    if (patch.accountId !== undefined) {
      setAccountChoice(patch.accountId);
      // As a change of account does: the other currency goes when it is the new account's own.
      const nextCurrency = now.destinations.find((candidate) => candidate.id === patch.accountId)?.currency;
      if (patch.currency === undefined && now.currency === nextCurrency) {
        setCurrency('');
        setPaid('');
      }
    }
    if (patch.currency !== undefined) setCurrency(patch.currency);
    if (patch.paid !== undefined) setPaid(patch.paid);
    if (patch.otherOpen !== undefined) setOtherOpen(patch.otherOpen);
    if (patch.amount !== undefined) setAmount(patch.amount);
    if (patch.categoryId !== undefined) setCategoryId(patch.categoryId);
    if (patch.extraCategoryIds !== undefined) setExtraCategoryIds(patch.extraCategoryIds);
    if (patch.tagIds !== undefined) setTagIds(patch.tagIds);
    if (patch.date !== undefined) setDate(patch.date);
    if (patch.note !== undefined) setNote(patch.note);
  }

  function changeCurrency(next: Currency | '') {
    setCurrency(next);
    if (next === '') setPaid('');
  }

  function remember(accountId: string, category: string) {
    // A wallet only takes income, so it is never the account the next expense starts on.
    if (accounts.some((option) => option.id === accountId)) writeStorage(lastAccountKey(userId), accountId);
    rememberCategory(category);
  }

  // A change that waits in the offline queue closes the sheet at once (the toast comes from the hook).
  useWhenQueued(create, () => {
    if (create.variables) remember(create.variables.accountId, create.variables.categoryId);
    onClose();
  });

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
        extraCategoryIds: extraCategoryIds.length > 0 ? extraCategoryIds : undefined,
        tagIds: tagIds.length > 0 ? tagIds : undefined,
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
          remember(account.id, categoryId);
          toast(kind === 'expense' ? t.expenseAdded : t.incomeAdded);
          onClose();
        },
        onError: (error) => {
          const { fields } = describeSaveError(error, FIELDS, createErrors());
          // A problem with the other currency must not stay out of sight.
          if ('originalAmount' in fields) setOtherOpen(true);
          // The server knows this id with other contents: the next save is a new entry.
          if (error instanceof ApiError && error.code === 'id_conflict') {
            setId(newId());
          }
        },
      },
    );
  }

  const form = (
    <form onSubmit={submit} onChange={() => sending.current || create.reset()} noValidate className={SHEET_GRID_CLASS}>
      <AmountHero
        label={t.amount}
        error={amountError}
        inputRef={amountInput}
        value={amount}
        onChange={setAmount}
        onBlur={() => setAmountLeft(amount.trim() !== '')}
        currency={account.currency}
        tone={kind === 'expense' ? 'bg-mist' : 'bg-mint'}
      />

      {/* On a desktop the categories fill the right column, beside every other field. */}
      <CategoryPicker
        kind={kind}
        categories={chipsFor(categories, kind, recent)}
        value={categoryId}
        extras={extraCategoryIds}
        onChange={(main, extras) => {
          setCategoryId(main);
          setExtraCategoryIds(extras);
        }}
        onCreated={(category) => setRecent((ids) => [category.id, ...ids])}
        error={categoryError}
        className={CATEGORY_COLUMN_CLASS}
      />

      <Field label={kind === 'expense' ? t.paidFrom : t.paidInto}>
        {(a11y) => (
          <Select {...a11y} value={account.id} onChange={(event) => changeAccount(event.target.value)}>
            {destinations.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <DateField error={dateError} value={date} onChange={setDate} today={today} />

      <Field label={t.note} error={errors.fieldError('note')}>
        {(a11y) => (
          <TextInput
            {...a11y}
            type="text"
            maxLength={500}
            autoComplete="off"
            placeholder={t.optional}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
      </Field>

      <TagPicker value={tagIds} onChange={setTagIds} />

      <OtherCurrencySection
        open={otherOpen}
        onOpenChange={setOtherOpen}
        kind={kind}
        accountCurrency={account.currency}
        currency={currency}
        amount={paid}
        onCurrencyChange={changeCurrency}
        onAmountChange={setPaid}
        amountError={paidError}
      />

      {/*
        Save stays in reach at the foot of the sheet while the fields above scroll under it. The
        sheet's bottom padding is covered too, so nothing peeks out below the button.
      */}
      <div className={`${SHEET_FOOTER_CLASS} flex flex-col gap-3`}>
        <button type="submit" disabled={create.isPending} className={PRIMARY_BUTTON_CLASS}>
          {create.isPending ? t.saving : t.save}
        </button>
        <SaveAlert message={errors.general} />
      </div>
    </form>
  );

  if (!describe) return form;
  // Above the form, not in it: Enter in the sentence box fills the sheet and never saves.
  return (
    <div className="flex flex-col gap-5">
      <DescribeRow kind={kind} onDraft={takeDraft} />
      {form}
    </div>
  );
}
