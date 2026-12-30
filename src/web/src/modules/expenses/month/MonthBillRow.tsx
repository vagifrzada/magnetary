import { formatMoney, type MonthBillView } from '@magnetary/shared';
import { useRef, type RefObject } from 'react';
import { CheckRow } from '../../../components/CheckRow';
import { formatDay, formatMonthName } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { useAsked } from '../../../lib/useAsked';
import { useToast } from '../../../components/Toast';
import { useRemoveMonthBill, useUnpayBill } from '../hooks';
import { formatBillAmount } from '../BillFields';
import { messages } from './messages';

type MonthBillRowProps = {
  bill: MonthBillView;
  month: string;
  today: string;
  /** The name of the account a paid bill came out of, when it is known. */
  paidFrom: string | undefined;
  onPay: (bill: MonthBillView) => void;
  /** Where focus goes when the last row is removed. */
  addButton: RefObject<HTMLElement | null>;
};

/** One bill of the month: ticking it opens the pay sheet (or undoes the payment), and an unpaid one can be removed. */
export function MonthBillRow({ bill, month, today, paidFrom, onPay, addButton }: MonthBillRowProps) {
  const t = useT(messages);
  const unpay = useUnpayBill(month);
  const toast = useToast();
  const { paid } = bill;

  function toggle() {
    if (paid === null) onPay(bill);
    // Paid offline before the server stored its month: there is no row to undo it on yet.
    else if (bill.preview) toast(t.undoAfterSync);
    else unpay.mutate({ month, bill });
  }
  // A stored row that is unpaid and past its due date; a preview is not due yet.
  const overdue = paid === null && !bill.preview && bill.dueDate < today;

  // The stored payment is an expense, so its amount is negative; the row shows what left the account.
  const amount = paid
    ? formatMoney(Math.abs(paid.amountMinor), paid.currency)
    : formatBillAmount(bill.amountMinor, bill.currency);
  const detail = paid
    ? paidFrom === undefined
      ? t.paidOn(formatDay(paid.date))
      : t.paidFrom(paidFrom)
    : t.dueOn(formatDay(bill.dueDate));

  return (
    <div className="flex items-center">
      <div className="min-w-0 flex-1">
        <CheckRow
          checked={paid !== null}
          onToggle={toggle}
          label={bill.name}
          truncate
          tag={bill.preview ? t.previewTag : bill.billId === null ? t.oneOff : undefined}
          meta={
            // One line, like a to-do's count: the detail is cut when it is long, so a row is never taller than a to-do.
            <span className="flex items-center gap-3">
              {overdue ? (
                <span className="rounded-full bg-pomegranate/10 px-2 py-0.5 text-xs font-semibold text-pomegranate">
                  {t.overdue}
                </span>
              ) : (
                <span className="max-w-20 truncate text-ink/72 sm:max-w-44">{detail}</span>
              )}
              <span>{amount}</span>
            </span>
          }
        />
      </div>
      {paid === null ? (
        <RemoveBill bill={bill} month={month} addButton={addButton} />
      ) : (
        // Keeps a paid row's amount in line with the unpaid rows' above and below it.
        <span aria-hidden="true" className="size-11 shrink-0" />
      )}
    </div>
  );
}

/**
 * Keeps the keyboard where it was when a bill goes: the next row's checkbox, else the previous row's, else the Add a
 * bill button. Focus that has meanwhile moved somewhere else is left alone.
 */
function focusNeighbor(removeButton: HTMLElement | null, fallback: HTMLElement | null) {
  const row = removeButton?.parentElement;
  const list = removeButton?.closest('ul');
  if (!row || !list) return;
  const active = document.activeElement;
  if (active && active !== document.body && !row.contains(active)) return;
  const boxes = [...list.querySelectorAll<HTMLElement>('[role="checkbox"]')];
  const here = boxes.findIndex((box) => row.contains(box));
  (boxes[here + 1] ?? boxes[here - 1] ?? fallback)?.focus();
}

/** A quiet remove at the end of an unpaid bill: the first tap asks, the second removes, and the question lapses after 3 seconds. */
function RemoveBill({
  bill,
  month,
  addButton,
}: {
  bill: MonthBillView;
  month: string;
  addButton: RefObject<HTMLElement | null>;
}) {
  const t = useT(messages);
  const remove = useRemoveMonthBill(month);
  const [asked, setAsked] = useAsked();
  const button = useRef<HTMLButtonElement>(null);

  function press() {
    if (!asked) {
      setAsked(true);
      return;
    }
    setAsked(false);
    // The row goes at once, taking this button with it, so focus moves first.
    focusNeighbor(button.current, addButton.current);
    // The hook reports a failure, so nothing here outlives the row.
    remove.mutate({ month, bill });
  }

  return (
    <button
      ref={button}
      type="button"
      onClick={press}
      aria-label={asked ? t.tapAgainTo(bill.name) : t.removeFrom(bill.name, formatMonthName(month))}
      className={`shrink-0 rounded-full outline-offset-2 focus-visible:outline-2 ${
        asked
          ? 'min-h-11 bg-pomegranate px-3 text-sm font-semibold text-white focus-visible:outline-pomegranate'
          : 'grid size-11 place-items-center text-ink/72 focus-visible:outline-teal active:bg-teal/10'
      }`}
    >
      {asked ? (
        t.tapAgain
      ) : (
        <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5">
          <path d="M5.5 5.5l9 9m0-9l-9 9" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" />
        </svg>
      )}
    </button>
  );
}
