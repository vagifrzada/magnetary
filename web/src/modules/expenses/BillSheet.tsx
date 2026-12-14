import {
  fromMinor,
  sameMonthSchedule,
  type BillPatch,
  type BillView,
  type CategoryView,
  type MonthSchedule,
} from '@magnetary/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { SaveAlert, Segmented, SelectField, SubmitButton, TextField, type Option } from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { useCurrency } from '../../lib/currency';
import { newId } from '../../lib/newId';
import { useFormErrors } from '../../lib/useFormErrors';
import {
  BILL_FIELD_FAILURES,
  BillFields,
  billFieldErrors,
  parseBillAmount,
  WithCategories,
  type BillFieldValues,
} from './BillFields';
import { useCreateBill, usePatchBill } from './hooks';

type BillSheetProps = {
  open: boolean;
  /** The bill to edit, or null to add a new one. */
  bill: BillView | null;
  /** The category a new bill starts in, when it is added from that category's card. */
  categoryId?: string;
  onClose: () => void;
};

/** Adds a recurring bill or edits one: what it costs, where it is filed and when it falls due. */
export function BillSheet({ open, bill, categoryId, onClose }: BillSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title={bill === null ? 'Add bill' : 'Edit bill'}>
      <WithCategories>
        {(categories) => <BillForm bill={bill} categoryId={categoryId} categories={categories} onDone={onClose} />}
      </WithCategories>
    </BottomSheet>
  );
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
const KNOWN = { ...BILL_FIELD_FAILURES, bill_archived: { message: BILL_ARCHIVED } };

/** The server names the schedule's day and month; the form's Due day and Due month fields hold them. */
function renameScheduleIssues(error: unknown): unknown {
  if (!(error instanceof ApiError) || error.code !== 'validation' || !Array.isArray(error.issues)) return error;
  const issues = (error.issues as { path?: unknown; message?: unknown }[]).map((issue) => {
    if (!Array.isArray(issue.path) || issue.path[0] !== 'schedule') return issue;
    return { ...issue, path: [SCHEDULE_FIELDS[String(issue.path[1])] ?? 'schedule'] };
  });
  return new ApiError(error.status, error.code, issues);
}

type BillFormProps = {
  bill: BillView | null;
  categoryId?: string;
  categories: CategoryView[];
  onDone: () => void;
};

function BillForm({ bill, categoryId: startCategory, categories, onDone }: BillFormProps) {
  const { currency: displayCurrency } = useCurrency();
  const [values, setValues] = useState<BillFieldValues>({
    name: bill?.name ?? '',
    amount: bill && bill.amountMinor !== null ? fromMinor(bill.amountMinor) : '',
    currency: bill?.currency ?? displayCurrency,
    categoryId: bill?.categoryId ?? startCategory ?? '',
    accountId: bill?.accountId ?? '',
  });
  const [cadence, setCadence] = useState<MonthSchedule['kind']>(bill?.schedule.kind ?? 'monthly');
  const [dueDay, setDueDay] = useState(bill ? String(bill.schedule.day) : '');
  const [dueMonth, setDueMonth] = useState(bill?.schedule.kind === 'yearly' ? String(bill.schedule.month) : '');
  // The id belongs to this bill, not to one request, so a retry cannot add it twice.
  const [id, setId] = useState(newId);
  const create = useCreateBill();
  const update = usePatchBill();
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
    const parsedAmount = parseBillAmount(values.amount);
    const day = /^\d{1,2}$/.test(dueDay.trim()) ? Number(dueDay.trim()) : 0;
    const found = billFieldErrors(values);
    if (day < 1 || day > 31) found.dueDay = 'Enter a day from 1 to 31.';
    if (cadence === 'yearly' && dueMonth === '') found.dueMonth = 'Pick the month it’s due.';
    if (!errors.check(found) || parsedAmount === undefined) return;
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
    if (parsedAmount !== (bill.amountMinor === null ? null : fromMinor(bill.amountMinor))) change.amount = parsedAmount;
    if (currency !== bill.currency) change.currency = currency;
    if (categoryId !== bill.categoryId) change.categoryId = categoryId;
    if ((accountId || null) !== bill.accountId) change.accountId = accountId || null;
    if (!sameMonthSchedule(schedule, bill.schedule)) change.schedule = schedule;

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
