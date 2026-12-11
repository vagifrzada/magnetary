import {
  CURRENCIES,
  fromMinor,
  type AccountView,
  type BillPatch,
  type BillView,
  type CategoryView,
  type Currency,
  type MonthSchedule,
} from '@board/shared';
import { useId, useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import {
  SaveAlert,
  Segmented,
  SelectField,
  SubmitButton,
  TextField,
  type Option,
} from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { useCurrency } from '../../lib/currency';
import { accountLabel } from '../../lib/format';
import { parseAmountInput } from '../../lib/moneyInput';
import { newId } from '../../lib/newId';
import { useAccounts, useAllCategories } from '../money/public';
import { useFormErrors } from '../../lib/useFormErrors';
import { LoadError } from '../../components/parts';
import { useCreateBill, useUpdateBill } from './hooks';

type BillSheetProps = {
  open: boolean;
  /** The bill to edit, or null to add a new one. */
  bill: BillView | null;
  onClose: () => void;
};

/** Adds a recurring bill or edits one: what it costs, where it is filed and when it falls due. */
export function BillSheet({ open, bill, onClose }: BillSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title={bill === null ? 'New bill' : 'Edit bill'}>
      <BillBody bill={bill} onDone={onClose} />
    </BottomSheet>
  );
}

/** The form needs the categories to pick from, so it waits for them. */
function BillBody({ bill, onDone }: { bill: BillView | null; onDone: () => void }) {
  const categories = useAllCategories();

  if (categories.data === undefined) {
    return categories.isError ? (
      <LoadError
        message="Couldn’t load your categories."
        onRetry={() => void categories.refetch()}
        retrying={categories.isFetching}
      />
    ) : (
      <p className="text-base text-ink/72">Loading your categories…</p>
    );
  }
  return <BillForm bill={bill} categories={categories.data} onDone={onDone} />;
}

const CADENCES = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
];
const CURRENCY_OPTIONS = CURRENCIES.map((code) => ({ value: code, label: code }));
const MONTH_OPTIONS: Option[] = [
  { value: '', label: 'Pick a month' },
  ...[
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ].map((label, index) => ({ value: String(index + 1), label })),
];
const FIELDS = ['name', 'amount', 'categoryId', 'accountId', 'dueDay', 'dueMonth'];
const SCHEDULE_FIELDS: Record<string, string> = { day: 'dueDay', month: 'dueMonth' };
const KNOWN = {
  unknown_category: { message: 'Pick an expense category.', field: 'categoryId' },
  category_kind_mismatch: { message: 'Pick an expense category.', field: 'categoryId' },
  account_archived: { message: 'This account is archived.', field: 'accountId' },
  not_found: { message: 'That account no longer exists.' },
  id_conflict: { message: 'An earlier try may have been saved. Check the list, then save again.' },
};

/** The server names the schedule's day and month; the form's Due day and Due month fields hold them. */
function renameScheduleIssues(error: unknown): unknown {
  if (!(error instanceof ApiError) || error.code !== 'validation' || !Array.isArray(error.issues)) return error;
  const issues = (error.issues as { path?: unknown; message?: unknown }[]).map((issue) => {
    if (!Array.isArray(issue.path) || issue.path[0] !== 'schedule') return issue;
    return { ...issue, path: [SCHEDULE_FIELDS[String(issue.path[1])] ?? 'schedule'] };
  });
  return new ApiError(error.status, error.code, issues);
}

const sameSchedule = (a: MonthSchedule, b: MonthSchedule): boolean =>
  a.kind === b.kind && a.day === b.day && (a.kind === 'monthly' || (b.kind === 'yearly' && a.month === b.month));

/** Active expense categories, plus the bill's own when it has since been archived. */
function categoryOptions(categories: CategoryView[], bill: BillView | null): Option[] {
  const options = categories
    .filter((category) => category.kind === 'expense' && !category.archived)
    .map((category) => ({ value: category.id, label: category.name }));
  const own = categories.find((category) => category.id === bill?.categoryId);
  if (own && own.archived) options.push({ value: own.id, label: `${own.name} (archived)` });
  return bill === null ? [{ value: '', label: 'Pick a category' }, ...options] : options;
}

/** No default account, the active accounts, and the bill's own when it is no longer among them. */
function accountOptions(accounts: AccountView[], current: string): Option[] {
  const options = [
    { value: '', label: 'No default account' },
    ...accounts.map((account) => ({ value: account.id, label: accountLabel(account) })),
  ];
  if (current !== '' && !accounts.some((account) => account.id === current)) {
    options.push({ value: current, label: 'Archived account' });
  }
  return options;
}

type BillFormProps = {
  bill: BillView | null;
  categories: CategoryView[];
  onDone: () => void;
};

function BillForm({ bill, categories, onDone }: BillFormProps) {
  const { currency: displayCurrency } = useCurrency();
  const [name, setName] = useState(bill?.name ?? '');
  const [amount, setAmount] = useState(bill ? fromMinor(bill.amountMinor) : '');
  const [currency, setCurrency] = useState<Currency>(bill?.currency ?? displayCurrency);
  const [categoryId, setCategoryId] = useState(bill?.categoryId ?? '');
  const [accountId, setAccountId] = useState(bill?.accountId ?? '');
  const [cadence, setCadence] = useState<MonthSchedule['kind']>(bill?.schedule.kind ?? 'monthly');
  const [dueDay, setDueDay] = useState(bill ? String(bill.schedule.day) : '');
  const [dueMonth, setDueMonth] = useState(bill?.schedule.kind === 'yearly' ? String(bill.schedule.month) : '');
  const [on, setOn] = useState(bill?.on ?? true);
  // The id belongs to this bill, not to one request, so a retry cannot add it twice.
  const [id, setId] = useState(newId);
  const accounts = useAccounts();
  const create = useCreateBill();
  const update = useUpdateBill();
  const save = bill ? update : create;
  const errors = useFormErrors(
    { isError: save.isError, error: renameScheduleIssues(save.error), reset: save.reset },
    FIELDS,
    KNOWN,
  );
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  const activeLabelId = useId();
  const activeHintId = useId();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const trimmed = name.trim();
    const parsedAmount = parseAmountInput(amount);
    const day = /^\d{1,2}$/.test(dueDay.trim()) ? Number(dueDay.trim()) : 0;
    const found: Record<string, string> = {};
    if (trimmed === '') found.name = 'Enter a name.';
    else if (trimmed.length > 60) found.name = 'Use 60 characters or fewer.';
    if (parsedAmount === null) found.amount = 'Enter an amount like 100.00.';
    if (categoryId === '') found.categoryId = 'Pick a category.';
    if (day < 1 || day > 31) found.dueDay = 'Enter a day from 1 to 31.';
    if (cadence === 'yearly' && dueMonth === '') found.dueMonth = 'Pick the month it’s due.';
    if (!errors.check(found) || parsedAmount === null) return;
    const schedule: MonthSchedule =
      cadence === 'yearly' ? { kind: 'yearly', month: Number(dueMonth), day } : { kind: 'monthly', day };

    sending.current = true;
    const callbacks = {
      onSettled: () => {
        sending.current = false;
      },
      onSuccess: () => {
        toast(bill ? 'Bill saved' : 'Bill added');
        onDone();
      },
      onError: (error: Error) => {
        // The server knows this id with other contents: the next save is a new bill.
        if (error instanceof ApiError && error.code === 'id_conflict') setId(newId());
      },
    };

    if (bill === null) {
      create.mutate(
        { id, name: trimmed, amount: parsedAmount, currency, categoryId, accountId: accountId || null, schedule },
        callbacks,
      );
      return;
    }

    // Only what changed goes to the server; the schedule travels whole.
    const change: BillPatch = {};
    if (trimmed !== bill.name) change.name = trimmed;
    if (parsedAmount !== fromMinor(bill.amountMinor)) change.amount = parsedAmount;
    if (currency !== bill.currency) change.currency = currency;
    if (categoryId !== bill.categoryId) change.categoryId = categoryId;
    if ((accountId || null) !== bill.accountId) change.accountId = accountId || null;
    if (!sameSchedule(schedule, bill.schedule)) change.schedule = schedule;
    if (on !== bill.on) change.on = on;

    if (Object.keys(change).length === 0) {
      sending.current = false;
      onDone();
      return;
    }
    update.mutate({ id: bill.id, patch: change }, callbacks);
  }

  /** Clears the field's message, and the old failure, when its value changes. */
  function edit<T>(field: string, set: (value: T) => void) {
    return (value: T) => {
      set(value);
      errors.changed(field);
    };
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <TextField
        label="Name"
        value={name}
        onChange={edit('name', setName)}
        error={errors.fieldError('name')}
      />
      <div className="grid grid-cols-[1fr_7rem] gap-3">
        <TextField
          label="Amount"
          value={amount}
          onChange={edit('amount', setAmount)}
          error={errors.fieldError('amount')}
          inputMode="decimal"
          numeric
        />
        <SelectField
          label="Currency"
          value={currency}
          onChange={(value) => setCurrency(value as Currency)}
          options={CURRENCY_OPTIONS}
        />
      </div>
      <SelectField
        label="Category"
        value={categoryId}
        onChange={edit('categoryId', setCategoryId)}
        options={categoryOptions(categories, bill)}
        error={errors.fieldError('categoryId')}
      />
      {accounts.data === undefined && accounts.isError ? (
        <LoadError
          message="Couldn’t load your accounts."
          onRetry={() => void accounts.refetch()}
          retrying={accounts.isFetching}
        />
      ) : (
        <SelectField
          label="Default account"
          value={accountId}
          onChange={edit('accountId', setAccountId)}
          options={
            accounts.data === undefined
              ? [{ value: accountId, label: 'Loading…' }]
              : accountOptions(accounts.data, accountId)
          }
          error={errors.fieldError('accountId')}
        />
      )}
      <Segmented
        legend="Repeats"
        value={cadence}
        onChange={(value) => {
          setCadence(value as MonthSchedule['kind']);
          errors.changed('dueMonth');
        }}
        options={CADENCES}
      />
      <div className="grid grid-cols-2 items-start gap-3">
        <TextField
          label="Due day"
          value={dueDay}
          onChange={edit('dueDay', setDueDay)}
          error={errors.fieldError('dueDay')}
          inputMode="numeric"
          numeric
        />
        {cadence === 'yearly' && (
          <SelectField
            label="Due month"
            value={dueMonth}
            onChange={edit('dueMonth', setDueMonth)}
            options={MONTH_OPTIONS}
            error={errors.fieldError('dueMonth')}
          />
        )}
      </div>
      {bill !== null && (
        <label className="group flex min-h-12 items-center justify-between gap-4">
          <span>
            <span id={activeLabelId} className="block text-base font-medium text-ink">
              Active
            </span>
            <span id={activeHintId} className="block text-sm text-ink/72">
              Bills that are off stay out of the monthly checklist.
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={on}
            onChange={(event) => setOn(event.target.checked)}
            aria-labelledby={activeLabelId}
            aria-describedby={activeHintId}
            className="sr-only"
          />
          <span
            aria-hidden="true"
            className="relative h-8 w-14 shrink-0 rounded-full border border-teal/55 bg-white transition-colors group-has-[:checked]:border-teal group-has-[:checked]:bg-teal group-has-[:focus-visible]:outline-2 group-has-[:focus-visible]:outline-offset-2 group-has-[:focus-visible]:outline-teal"
          >
            <span className="absolute top-0.5 left-0.5 size-6 rounded-full bg-teal transition-transform group-has-[:checked]:translate-x-6 group-has-[:checked]:bg-white" />
          </span>
        </label>
      )}
      <SubmitButton
        pending={save.isPending}
        label={bill === null ? 'Add bill' : 'Save'}
        pendingLabel={bill === null ? 'Adding bill…' : 'Saving…'}
      />
      <SaveAlert message={errors.general} />
    </form>
  );
}
