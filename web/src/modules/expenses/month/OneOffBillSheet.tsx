import { monthOf, periodEnd, periodStart, type CategoryView } from '@magnetary/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../../components/BottomSheet';
import { Field, SaveAlert, SubmitButton, TextInput } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { useCurrency } from '../../../lib/currency';
import { formatMonthName } from '../../../lib/format';
import { parseAmountInput } from '../../../lib/moneyInput';
import { newId } from '../../../lib/newId';
import { useFormErrors } from '../../../lib/useFormErrors';
import { useToday } from '../../../lib/useToday';
import { BILL_FIELD_FAILURES, BillFields, billFieldErrors, WithCategories, type BillFieldValues } from '../BillFields';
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
      <WithCategories>
        {(categories) => <OneOffForm month={month} categories={categories} onDone={onClose} />}
      </WithCategories>
    </BottomSheet>
  );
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
    ...BILL_FIELD_FAILURES,
    not_in_month: { message: dayMessage, field: 'dueDate' },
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
    const found = billFieldErrors(values);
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
