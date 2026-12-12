import { formatMoney, type ChecklistItem } from '@board/shared';
import { useState } from 'react';
import { CheckRow } from '../../components/CheckRow';
import { useToast } from '../../components/Toast';
import { formatDay, formatMonthName } from '../../lib/format';
import { useAccounts } from '../money/public';
import { useChecklist, useUnpayBill } from './hooks';
import { LoadError, SkeletonRows } from '../../components/parts';
import { TileFrame } from '../../components/Tile';
import { PayBillSheet } from './PayBillSheet';

type BillsChecklistProps = {
  month: string;
  today: string;
};

/** This month's bills to tick off. Ticking one opens the pay sheet; unticking removes the payment. */
export function BillsChecklist({ month, today }: BillsChecklistProps) {
  const checklist = useChecklist(month);
  const accounts = useAccounts();
  const [paying, setPaying] = useState<ChecklistItem | null>(null);
  const bills = checklist.data;
  const accountNames = new Map(accounts.data?.map((account) => [account.id, account.name]));
  const paidCount = bills?.filter((bill) => bill.paid !== null).length ?? 0;

  return (
    <TileFrame
      title={`${formatMonthName(month)} bills`}
      tone="blush"
      aside={bills && bills.length > 0 ? `${paidCount} of ${bills.length} paid` : undefined}
      busy={checklist.isPending}
    >
      {/* Rows sit 8 px in from their own edge, so the list steps out to line them up with the title. */}
      <div className="-mx-2 mt-1">
        {bills ? (
          bills.length === 0 ? (
            <p className="px-2 py-3 text-sm">No bills yet. Add the ones you pay every month.</p>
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
      </div>
      <PayBillSheet bill={paying} month={month} onClose={() => setPaying(null)} />
    </TileFrame>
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
          {overdue ? (
            <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-pomegranate">{detail}</span>
          ) : (
            <span className="text-ink/72">{detail}</span>
          )}
        </span>
      }
    />
  );
}
