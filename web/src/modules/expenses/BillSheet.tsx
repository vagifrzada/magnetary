import { fromMinor, type BillPatch, type BillView, type CategoryView, type MonthSchedule } from '@board/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { SaveAlert, Segmented, SelectField, SubmitButton, TextField, type Option } from '../../components/formControls';
import { LoadError } from '../../components/parts';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { useCurrency } from '../../lib/currency';
import { parseAmountInput } from '../../lib/moneyInput';
import { newId } from '../../lib/newId';
import { useFormErrors } from '../../lib/useFormErrors';
import { useAllCategories } from '../money/public';
import { BillFields, type BillFieldValues } from './BillFields';
import { useCreateBill, usePatchBill } from './hooks';

type BillSheetProps = {
  open: boolean;
  /** The bill to edit, or null to add a new one. */
  bill: BillView | null;
  onClose: () => void;
};

/** Adds a recurring bill or edits one: what it costs, where it is filed and when it falls due. */
export function BillSheet({ open, bill, onClose }: BillSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title={bill === null ? 'Add bill' : 'Edit bill'}>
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
export const BILL_ARCHIVED = 'This bill is archived. Restore it to change it.';
const KNOWN = {
  unknown_category: { message: 'Pick an expense category.', field: 'categoryId' },
  category_kind_mismatch: { message: 'Pick an expense category.', field: 'categoryId' },
  account_archived: { message: 'This account is archived.', field: 'accountId' },
  not_found: { message: 'That account no longer exists.' },
  bill_archived: { message: BILL_ARCHIVED },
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

type BillFormProps = {
  bill: BillView | null;
  categories: CategoryView[];
  onDone: () => void;
};

function BillForm({ bill, categories, onDone }: BillFormProps) {
  const { currency: displayCurrency } = useCurrency();
  const [values, setValues] = useState<BillFieldValues>({
    name: bill?.name ?? '',
    amount: bill ? fromMinor(bill.amountMinor) : '',
    currency: bill?.currency ?? displayCurrency,
    categoryId: bill?.categoryId ?? '',
    accountId: bill?.accountId ?? '',
  });
  const [cadence, setCadence] = useState<MonthSchedule['kind']>(bill?.schedule.kind ?? 'monthly');
  const [dueDay, setDueDay] = useState(bill ? String(bill.schedule.day) : '');
  const [dueMonth, setDueMonth] = useState(bill?.schedule.kind === 'yearly' ? String(bill.schedule.month) : '');
  // The id belongs to this bill, not to one request, so a retry cannot add it twice.
  const [id, setId] = useState(newId);
  const create = useCreateBill();
  // Only edits send it, so adding has no bill to name.
  const update = usePatchBill(bill?.id ?? '');
  const save = bill ? update : create;
  const errors = useFormErrors(
    { isError: save.isError, error: renameScheduleIssues(save.error), reset: save.reset },
    FIELDS,
    KNOWN,
  );
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const { currency, categoryId, accountId } = values;
    const trimmed = values.name.trim();
    const parsedAmount = parseAmountInput(values.amount);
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

    if (Object.keys(change).length === 0) {
      sending.current = false;
      onDone();
      return;
    }
    update.mutate(change, callbacks);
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
      <BillFields
        values={values}
        onChange={(field, value) => setValues((current) => ({ ...current, [field]: value }))}
        errors={errors}
        categories={categories}
        bill={bill}
      />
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
      <SubmitButton
        pending={save.isPending}
        label={bill === null ? 'Add bill' : 'Save'}
        pendingLabel={bill === null ? 'Adding bill…' : 'Saving…'}
      />
      <SaveAlert message={errors.general} />
    </form>
  );
}
