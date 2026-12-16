import {
  formatMoney,
  fromMinor,
  type AccountView,
  type CategoryView,
  type Currency,
  type TransactionPatch,
  type TransactionView,
} from '@magnetary/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../../components/BottomSheet';
import { AmountInput, Field, PRIMARY_BUTTON_CLASS, SaveAlert, TextInput } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { formatDay } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { amountMessage, parseAmountInput } from '../../../lib/moneyInput';
import { describeDeleteError } from '../../../lib/sheetErrors';
import { useAsked } from '../../../lib/useAsked';
import { useFormErrors } from '../../../lib/useFormErrors';
import { isEditable } from './describe';
import { editErrors } from './errors';
import { CategoryChips, OtherCurrency } from './fields';
import { useDeleteTransaction, usePatchTransaction } from './hooks';
import { messages } from './messages';

/** The fields a server message can be shown next to. */
const FIELDS = ['amount', 'date', 'note', 'originalAmount'];

type TransactionFormProps = {
  open: boolean;
  /** The row being looked at. It stays set while the sheet slides away. */
  transaction: TransactionView | null;
  /** What the row is called in the list; transfers and the like are titled with it. */
  label: string;
  account: AccountView | undefined;
  /** Every category, archived ones too: a row keeps the category it was filed under. */
  categories: CategoryView[];
  onClose: () => void;
};

/** Opens a row of the list: its fields to change for an expense or income, only Delete for the rest. */
export function TransactionForm({ open, transaction, label, account, categories, onClose }: TransactionFormProps) {
  const t = useT(messages);
  const editable = transaction !== null && isEditable(transaction);
  const title = transaction === null ? '' : editable ? t.kinds[transaction.kind].edit : label;

  return (
    <BottomSheet open={open} onClose={onClose} title={title}>
      {transaction &&
        (editable ? (
          <EditFields transaction={transaction} account={account} categories={categories} onClose={onClose} />
        ) : (
          <Summary transaction={transaction} account={account} onClose={onClose} />
        ))}
    </BottomSheet>
  );
}

function AccountLine({ account }: { account: AccountView | undefined }) {
  const t = useT(messages);
  return (
    <div>
      <p className="text-sm font-medium text-ink">{t.account}</p>
      <p className="mt-1.5 text-base text-ink">{account?.name ?? t.unknownAccount}</p>
    </div>
  );
}

/** A correction's balance before and after it, side by side. */
function BalanceChange({
  beforeMinor,
  afterMinor,
  currency,
}: {
  beforeMinor: number;
  afterMinor: number;
  currency: Currency;
}) {
  const t = useT(messages);
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3">
      <div>
        <p className="text-sm font-medium text-ink">{t.balanceBefore}</p>
        <p className="num mt-1.5 text-base text-ink wrap-anywhere">{formatMoney(beforeMinor, currency)}</p>
      </div>
      <span aria-hidden="true" className="pb-0.5 text-ink/72">
        →
      </span>
      <div>
        <p className="text-sm font-medium text-ink">{t.balanceAfter}</p>
        <p className="num mt-1.5 text-base font-semibold text-ink wrap-anywhere">{formatMoney(afterMinor, currency)}</p>
      </div>
    </div>
  );
}

/** A row that can only be deleted: what it is, then the delete button. */
function Summary({
  transaction,
  account,
  onClose,
}: {
  transaction: TransactionView;
  account: AccountView | undefined;
  onClose: () => void;
}) {
  const t = useT(messages);
  return (
    <div className="flex flex-col gap-5">
      <p className="num text-[26px] leading-none font-extrabold wrap-anywhere">
        {transaction.kind === 'correction' && transaction.amountMinor > 0 && '+'}
        {formatMoney(transaction.amountMinor, transaction.currency)}
      </p>
      {transaction.balanceBeforeMinor !== undefined && (
        <BalanceChange
          beforeMinor={transaction.balanceBeforeMinor}
          afterMinor={transaction.balanceBeforeMinor + transaction.amountMinor}
          currency={transaction.currency}
        />
      )}
      <AccountLine account={account} />
      <div>
        <p className="text-sm font-medium text-ink">{t.date}</p>
        <p className="mt-1.5 text-base text-ink">{formatDay(transaction.date)}</p>
      </div>
      {transaction.note && (
        <div>
          <p className="text-sm font-medium text-ink">{t.note}</p>
          <p className="mt-1.5 text-base text-ink">{transaction.note}</p>
        </div>
      )}
      {transaction.kind === 'transfer' && <p className="text-base text-ink/72">{t.transferTogether}</p>}
      <DeleteAction transaction={transaction} onDeleted={onClose} />
    </div>
  );
}

/** The amount paid in another currency, as the form shows it. */
function paidAmount(transaction: TransactionView): string {
  return transaction.originalAmountMinor === null ? '' : fromMinor(Math.abs(transaction.originalAmountMinor));
}

/** What changed since the row was opened, in the shape the server's patch wants. */
function changesOf(
  transaction: TransactionView,
  next: {
    amount: string;
    categoryId: string | null;
    date: string;
    note: string;
    currency: Currency | '';
    paid: string;
  },
): TransactionPatch {
  const patch: TransactionPatch = {};
  if (next.amount !== fromMinor(Math.abs(transaction.amountMinor))) patch.amount = next.amount;
  if (next.categoryId !== null && next.categoryId !== transaction.categoryId) {
    patch.categoryId = next.categoryId;
  }
  if (next.date !== transaction.date) patch.date = next.date;
  if (next.note !== transaction.note) patch.note = next.note;
  const paidChanged = next.currency !== (transaction.originalCurrency ?? '') || next.paid !== paidAmount(transaction);
  if (paidChanged) {
    patch.originalAmount = next.currency === '' ? null : next.paid;
    patch.originalCurrency = next.currency === '' ? null : next.currency;
  }
  return patch;
}

function EditFields({
  transaction,
  account,
  categories,
  onClose,
}: {
  transaction: TransactionView;
  account: AccountView | undefined;
  categories: CategoryView[];
  onClose: () => void;
}) {
  const t = useT(messages);
  const toast = useToast();
  const patch = usePatchTransaction();
  const [amount, setAmount] = useState(fromMinor(Math.abs(transaction.amountMinor)));
  const [categoryId, setCategoryId] = useState(transaction.categoryId);
  const [date, setDate] = useState(transaction.date);
  const [note, setNote] = useState(transaction.note);
  const [currency, setCurrency] = useState<Currency | ''>(transaction.originalCurrency ?? '');
  const [paid, setPaid] = useState(paidAmount(transaction));
  const [attempted, setAttempted] = useState(false);
  const sending = useRef(false);

  const chips = categories
    .filter(
      (category) =>
        category.kind === transaction.kind && (!category.archived || category.id === transaction.categoryId),
    )
    .sort((a, b) => a.position - b.position);
  const errors = useFormErrors(patch, FIELDS, editErrors());

  const amountError = attempted && parseAmountInput(amount) === null ? amountMessage() : errors.fieldError('amount');
  const dateError = attempted && date === '' ? t.pickDate : errors.fieldError('date');
  const paidError =
    attempted && currency !== '' && parseAmountInput(paid) === null
      ? amountMessage()
      : errors.fieldError('originalAmount');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    setAttempted(true);
    const amountValue = parseAmountInput(amount);
    const paidValue = currency === '' ? '' : parseAmountInput(paid);
    if (amountValue === null || date === '' || paidValue === null) return;

    const changes = changesOf(transaction, {
      amount: amountValue,
      categoryId,
      date,
      note: note.trim(),
      currency,
      paid: paidValue,
    });
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }
    sending.current = true;
    patch.mutate(
      { id: transaction.id, patch: changes },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast(t.changesSaved);
          onClose();
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <form
        onSubmit={submit}
        onChange={() => sending.current || patch.reset()}
        noValidate
        className="flex flex-col gap-5"
      >
        <AccountLine account={account} />
        <Field label={t.amount} error={amountError}>
          {(a11y) => <AmountInput {...a11y} value={amount} onChange={setAmount} currency={transaction.currency} />}
        </Field>
        <CategoryChips
          categories={chips}
          value={categoryId}
          onChange={setCategoryId}
          emptyMessage={t.addCategoryFirst}
        />
        <Field label={t.date} error={dateError}>
          {(a11y) => <TextInput {...a11y} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <Field label={t.note} error={errors.fieldError('note')}>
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
          kind={transaction.kind}
          accountCurrency={transaction.currency}
          currency={currency}
          amount={paid}
          onCurrencyChange={(next) => {
            setCurrency(next);
            if (next === '') setPaid('');
          }}
          onAmountChange={setPaid}
          amountError={paidError}
        />
        <div className="flex flex-col gap-3">
          <button type="submit" disabled={patch.isPending} className={PRIMARY_BUTTON_CLASS}>
            {patch.isPending ? t.saving : t.save}
          </button>
          <SaveAlert message={errors.general} />
        </div>
      </form>
      <DeleteAction transaction={transaction} onDeleted={onClose} />
    </div>
  );
}

/** Deleting takes two taps: the first asks, the second deletes, and the question lapses after 3 seconds. */
function DeleteAction({ transaction, onDeleted }: { transaction: TransactionView; onDeleted: () => void }) {
  const t = useT(messages);
  const toast = useToast();
  const remove = useDeleteTransaction();
  const [asked, setAsked] = useAsked();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  const words = t.kinds[transaction.kind];

  function press() {
    if (sending.current) return;
    if (!asked) {
      remove.reset();
      setAsked(true);
      return;
    }
    sending.current = true;
    setAsked(false);
    remove.mutate(transaction.id, {
      onSettled: () => {
        sending.current = false;
      },
      onSuccess: () => {
        toast(words.deleted);
        onDeleted();
      },
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={press}
        disabled={remove.isPending}
        className={`h-12 w-full rounded-full border text-base font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-pomegranate disabled:opacity-60 ${
          asked
            ? 'border-pomegranate bg-pomegranate text-white'
            : 'border-pomegranate/60 text-pomegranate active:bg-pomegranate/10'
        }`}
      >
        {remove.isPending ? t.deleting : asked ? t.tapAgain : words.remove}
      </button>
      <SaveAlert message={remove.isError ? describeDeleteError(remove.error) : null} />
    </div>
  );
}
