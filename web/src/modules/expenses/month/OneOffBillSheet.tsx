import { monthOf, periodEnd, periodStart, type CategoryView } from '@board/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../../components/BottomSheet';
import { Field, SaveAlert, SubmitButton, TextInput } from '../../../components/formControls';
import { LoadError } from '../../../components/parts';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { useCurrency } from '../../../lib/currency';
import { formatMonthName } from '../../../lib/format';
import { parseAmountInput } from '../../../lib/moneyInput';
import { newId } from '../../../lib/newId';
import { useFormErrors } from '../../../lib/useFormErrors';
import { useToday } from '../../../lib/useToday';
import { useAllCategories } from '../../money/public';
import { BillFields, type BillFieldValues } from '../BillFields';
import { useAddOneOffBill } from '../hooks';

type OneOffBillSheetProps = {
  month: string;
  open: boolean;
  onClose: () => void;
};

/** Adds a bill that belongs to one month only: what it costs, where it is filed and the day it falls due. */
export function OneOffBillSheet({ month, open, onClose }: OneOffBillSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title={`Add a bill for ${formatMonthName(month)}`}>
      <OneOffBody month={month} onDone={onClose} />
    </BottomSheet>
  );
}

/** The form needs the categories to pick from, so it waits for them. */
function OneOffBody({ month, onDone }: { month: string; onDone: () => void }) {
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
  return <OneOffForm month={month} categories={categories.data} onDone={onDone} />;
}

const FIELDS = ['name', 'amount', 'categoryId', 'accountId', 'dueDate'];

function OneOffForm({ month, categories, onDone }: { month: string; categories: CategoryView[]; onDone: () => void }) {
  const monthName = formatMonthName(month);
  const dayMessage = `Pick a day in ${monthName}.`;
  const today = useToday().date;
  const { currency: displayCurrency } = useCurrency();
  const [values, setValues] = useState<BillFieldValues>({
    name: '',
    amount: '',
    currency: displayCurrency,
    categoryId: '',
    accountId: '',
  });
  // Today when it is in the month, else the month's first day.
  const [dueDate, setDueDate] = useState(() => (monthOf(today) === month ? today : periodStart('month', month)));
  // The id belongs to this bill, not to one request, so a retry cannot add it twice.
  const [id, setId] = useState(newId);
  const add = useAddOneOffBill(month);
  const errors = useFormErrors(add, FIELDS, {
    unknown_category: { message: 'Pick an expense category.', field: 'categoryId' },
    category_kind_mismatch: { message: 'Pick an expense category.', field: 'categoryId' },
    account_archived: { message: 'This account is archived.', field: 'accountId' },
    not_found: { message: 'That account no longer exists.' },
    not_in_month: { message: dayMessage, field: 'dueDate' },
    id_conflict: { message: 'An earlier try may have been saved. Check the list, then save again.' },
  });
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const { currency, categoryId, accountId } = values;
    const trimmed = values.name.trim();
    const parsedAmount = parseAmountInput(values.amount);
    const found: Record<string, string> = {};
    if (trimmed === '') found.name = 'Enter a name.';
    else if (trimmed.length > 60) found.name = 'Use 60 characters or fewer.';
    if (parsedAmount === null) found.amount = 'Enter an amount like 100.00.';
    if (categoryId === '') found.categoryId = 'Pick a category.';
    if (monthOf(dueDate) !== month) found.dueDate = dayMessage;
    if (!errors.check(found) || parsedAmount === null) return;

    sending.current = true;
    add.mutate(
      { id, name: trimmed, amount: parsedAmount, currency, categoryId, accountId: accountId || null, dueDate },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast(`Bill added to ${monthName}`);
          onDone();
        },
        onError: (error) => {
          // The server knows this id with other contents: the next save is a new bill.
          if (error instanceof ApiError && error.code === 'id_conflict') setId(newId());
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <BillFields
        values={values}
        onChange={(field, value) => setValues((current) => ({ ...current, [field]: value }))}
        errors={errors}
        categories={categories}
        bill={null}
      />
      <Field label="Due date" error={errors.fieldError('dueDate')}>
        {(a11y) => (
          <TextInput
            {...a11y}
            type="date"
            min={periodStart('month', month)}
            max={periodEnd('month', month)}
            value={dueDate}
            onChange={(event) => {
              setDueDate(event.target.value);
              errors.changed('dueDate');
            }}
          />
        )}
      </Field>
      <SubmitButton pending={add.isPending} label="Add bill" pendingLabel="Adding bill…" />
      <SaveAlert message={errors.general} />
    </form>
  );
}
