import { formatMoney, type ChecklistItem, type ComingUpItem } from '@board/shared';
import { useId, useState } from 'react';
import { CheckRow } from '../../components/CheckRow';
import { useToast } from '../../components/Toast';
import { formatDay, formatMonthName } from '../../lib/format';
import { useAccounts, useChecklist, useUnpayBill } from '../../lib/queries';
import { LoadError, Section, SkeletonRows } from './parts';
import { PayBillSheet } from './PayBillSheet';

type BillsChecklistProps = {
  month: string;
  today: string;
  /** Next month's bills that fall due soon; this month's are in the checklist itself. */
  comingUp: ComingUpItem[];
};

/** This month's bills to tick off. Ticking one opens the pay sheet; unticking removes the payment. */
export function BillsChecklist({ month, today, comingUp }: BillsChecklistProps) {
  const checklist = useChecklist(month);
  const accounts = useAccounts();
  const [paying, setPaying] = useState<ChecklistItem | null>(null);
  const bills = checklist.data;
  const accountNames = new Map(accounts.data?.map((account) => [account.id, account.name]));
  const paidCount = bills?.filter((bill) => bill.paid !== null).length ?? 0;

  return (
    <Section
      title={`${formatMonthName(month)} bills`}
      aside={bills && bills.length > 0 ? `${paidCount} of ${bills.length} paid` : undefined}
      busy={checklist.isPending}
    >
      {bills ? (
        bills.length === 0 ? (
          <p className="px-2 py-3 text-base text-ink/72">No bills yet. Add them in Settings.</p>
        ) : (
          <ul>
            {bills.map((bill) => (
              <li key={bill.billId}>
                <BillRow
                  bill={bill}
                  month={month}
                  overdue={bill.paid === null && bill.dueDate < today}
                  paidFrom={bill.paid ? accountNames.get(bill.paid.accountId) : undefined}
                  onPay={setPaying}
                />
              </li>
            ))}
          </ul>
        )
      ) : checklist.isError ? (
        <LoadError
          message="Couldn’t load this section."
          onRetry={() => void checklist.refetch()}
          retrying={checklist.isFetching}
        />
      ) : (
        <SkeletonRows count={4} />
      )}
      <ComingUp items={comingUp} />
      <PayBillSheet bill={paying} month={month} onClose={() => setPaying(null)} />
    </Section>
  );
}

type BillRowProps = {
  bill: ChecklistItem;
  month: string;
  overdue: boolean;
  /** The name of the account a paid bill came out of, when it is known. */
  paidFrom: string | undefined;
  onPay: (bill: ChecklistItem) => void;
};

function BillRow({ bill, month, overdue, paidFrom, onPay }: BillRowProps) {
  const unpay = useUnpayBill(month);
  const toast = useToast();
  const { paid } = bill;

  function toggle() {
    if (paid === null) {
      onPay(bill);
      return;
    }
    unpay.mutate(bill.billId, { onError: () => toast('Couldn’t undo the payment. Try again.') });
  }

  // The stored payment is an expense, so its amount is negative; the row shows what left the account.
  const amount = paid
    ? formatMoney(Math.abs(paid.amountMinor), paid.currency)
    : formatMoney(bill.amountMinor, bill.currency);
  const detail = paid
    ? (paidFrom ?? `Paid ${formatDay(paid.date)}`)
    : overdue
      ? 'Overdue'
      : `Due ${formatDay(bill.dueDate)}`;

  return (
    <CheckRow
      checked={paid !== null}
      onToggle={toggle}
      label={bill.name}
      meta={
        <span className="flex flex-col items-end">
          <span>{amount}</span>{' '}
          <span className={overdue ? 'font-medium text-pomegranate' : 'text-ink/72'}>{detail}</span>
        </span>
      }
    />
  );
}

/** One quiet line per bill due early next month. */
function ComingUp({ items }: { items: ComingUpItem[] }) {
  const titleId = useId();
  if (items.length === 0) return null;

  return (
    <div className="mt-4 px-2">
      <h3 id={titleId} className="text-sm font-medium text-ink/72">
        Coming up
      </h3>
      <ul aria-labelledby={titleId} className="mt-1">
        {items.map((item) => (
          <li
            key={`${item.billId}-${item.dueDate}`}
            className="flex items-baseline gap-3 py-1 text-sm"
          >
            <span className="num w-12 shrink-0 text-ink/72">{formatDay(item.dueDate)}</span>
            <span className="min-w-0 flex-1 truncate text-ink">{item.name}</span>
            <span className="num shrink-0 text-ink">
              {formatMoney(item.amountMinor, item.currency)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
