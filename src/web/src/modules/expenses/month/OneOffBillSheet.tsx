import { monthOf, periodEnd, periodStart, type CategoryView } from '@magnetary/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../../components/BottomSheet';
import { DatePicker } from '../../../components/DatePicker';
import { Field, SaveAlert, SubmitButton } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { useCurrency } from '../../../lib/currency';
import { formatMonthName } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { newId } from '../../../lib/newId';
import { useWhenQueued } from '../../../offline';
import { useFormErrors } from '../../../lib/useFormErrors';
import { useToday } from '../../../lib/useToday';
import {
  billFieldFailures,
  BillFields,
  billFieldErrors,
  parseBillAmount,
  WithCategories,
  type BillFieldValues,
} from '../BillFields';
import { useAddOneOffBill } from '../hooks';
import { messages } from './messages';

type OneOffBillSheetProps = {
  month: string;
  open: boolean;
  onClose: () => void;
};

/** Adds a bill that belongs to one month only: what it costs, where it is filed and the day it falls due. */
export function OneOffBillSheet({ month, open, onClose }: OneOffBillSheetProps) {
  const t = useT(messages);
  return (
    <BottomSheet open={open} onClose={onClose} title={t.addFor(formatMonthName(month))}>
      <WithCategories>
        {(categories) => <OneOffForm month={month} categories={categories} onDone={onClose} />}
      </WithCategories>
    </BottomSheet>
  );
}

const FIELDS = ['name', 'amount', 'categoryId', 'accountId', 'dueDate'];

function OneOffForm({ month, categories, onDone }: { month: string; categories: CategoryView[]; onDone: () => void }) {
  const t = useT(messages);
  const monthName = formatMonthName(month);
  const dayMessage = t.pickDay(monthName);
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
    ...billFieldFailures(),
    not_in_month: { message: dayMessage, field: 'dueDate' },
  });
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  useWhenQueued(add, onDone);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const { currency, categoryId, accountId } = values;
    const trimmed = values.name.trim();
    const parsedAmount = parseBillAmount(values.amount);
    const found = billFieldErrors(values);
    if (monthOf(dueDate) !== month) found.dueDate = dayMessage;
    if (!errors.check(found) || parsedAmount === undefined) return;

    sending.current = true;
    add.mutate(
      {
        month,
        body: { id, name: trimmed, amount: parsedAmount, currency, categoryId, accountId: accountId || null, dueDate },
      },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast(t.billAdded(monthName));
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
      <Field label={t.dueDate} error={errors.fieldError('dueDate')}>
        {(a11y) => (
          <DatePicker
            {...a11y}
            min={periodStart('month', month)}
            max={periodEnd('month', month)}
            value={dueDate}
            onChange={(date) => {
              setDueDate(date);
              errors.changed('dueDate');
            }}
          />
        )}
      </Field>
      <SubmitButton pending={add.isPending} label={t.addBill} pendingLabel={t.addingBill} />
      <SaveAlert message={errors.general} />
    </form>
  );
}
