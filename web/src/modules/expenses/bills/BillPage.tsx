import { formatMoney, type BillDetailView, type BillView } from '@magnetary/shared';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '../../../components/formControls';
import { BackLink, LoadError, SkeletonRows } from '../../../components/parts';
import { Switch } from '../../../components/Switch';
import { TileFrame } from '../../../components/Tile';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { formatDay, formatMonthYear } from '../../../lib/format';
import { scheduleLabel, startsLabel, withStart } from '../../../lib/schedule';
import { useToday } from '../../../lib/useToday';
import { useAllAccounts, useAllCategories } from '../../money/public';
import { BILL_ARCHIVED, BillSheet } from '../BillSheet';
import { useBill, usePatchBill } from '../hooks';
import { formatBillAmount } from '../BillFields';

/** The server's own reason when the bill was archived meanwhile (on another device), else the usual advice. */
const failure = (error: unknown, fallback: string) =>
  error instanceof ApiError && error.code === 'bill_archived' ? BILL_ARCHIVED : fallback;

/** An unknown bill answers 404, and an id that is not even a bill id (a mistyped address) answers 400. */
const NOT_A_BILL = [400, 404];

/** One bill: what it costs, when it repeats, whether it joins each month, and every month it was paid. */
export function BillPage() {
  const { id = '' } = useParams();
  const bill = useBill(id);

  return (
    <div className="flex flex-col gap-4">
      <BackLink to="/expenses/bills">Bills</BackLink>
      {bill.data ? (
        <BillDetailPage bill={bill.data} />
      ) : bill.isError ? (
        bill.error instanceof ApiError && NOT_A_BILL.includes(bill.error.status) ? (
          <p className="text-base text-ink">Bill not found.</p>
        ) : (
          <LoadError
            message="Couldn’t load this bill."
            onRetry={() => void bill.refetch()}
            retrying={bill.isFetching}
          />
        )
      ) : (
        <SkeletonRows count={3} />
      )}
    </div>
  );
}

function BillDetailPage({ bill }: { bill: BillDetailView }) {
  const today = useToday().date;
  const navigate = useNavigate();
  const toast = useToast();
  const patch = usePatchBill();
  const categories = useAllCategories();
  const accounts = useAllAccounts();
  const [editing, setEditing] = useState(false);

  const starts = startsLabel(bill.activeFrom, today);
  const switchHint = !bill.on
    ? 'Switch on to start next month.'
    : starts !== null
      ? `${starts}.`
      : 'Joins each month it’s due in.';
  const category = categories.data?.find((candidate) => candidate.id === bill.categoryId)?.name;
  // Nothing until the accounts are known, so an active account is never called archived while they load.
  const accountName = (accountId: string) =>
    accounts.isPending ? null : (accounts.data?.find((account) => account.id === accountId)?.name ?? 'an account');

  function switchTo(on: boolean) {
    patch.mutate(
      { id: bill.id, patch: { on } },
      {
        onSuccess: (view: BillView) =>
          toast(on ? withStart('Bill switched on', view.activeFrom, today) : 'Bill switched off'),
        onError: (error) => toast(failure(error, 'Couldn’t switch the bill. Try again.'), 'error'),
      },
    );
  }

  function archive(archived: boolean) {
    patch.mutate(
      { id: bill.id, patch: { archived } },
      {
        onSuccess: (view: BillView) => {
          toast(archived ? 'Bill archived' : withStart('Bill restored', view.activeFrom, today));
          if (archived) void navigate('/expenses/bills');
        },
        onError: (error) =>
          toast(failure(error, `Couldn’t ${archived ? 'archive' : 'restore'} the bill. Try again.`), 'error'),
      },
    );
  }

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <h1 className="min-w-0 text-[32px] leading-tight font-extrabold tracking-[-0.02em] [overflow-wrap:anywhere] text-ink">
          {bill.name}
        </h1>
        {!bill.archived && (
          <button type="button" onClick={() => setEditing(true)} className={`shrink-0 ${SECONDARY_BUTTON_CLASS}`}>
            Edit
          </button>
        )}
      </div>

      <TileFrame title="Details" hideTitle>
        <p className="num text-[26px] leading-tight font-extrabold text-ink">
          {formatBillAmount(bill.amountMinor, bill.currency)}
        </p>
        <p className="mt-1 text-base text-ink">{scheduleLabel(bill.schedule)}</p>
        {category && <p className="text-sm text-ink/72">{category}</p>}
        {bill.accountId === null ? (
          <p className="text-sm text-ink/72">No default account</p>
        ) : (
          accountName(bill.accountId) !== null && (
            <p className="text-sm text-ink/72">Paid from {accountName(bill.accountId)}</p>
          )
        )}
      </TileFrame>

      {bill.archived ? (
        <>
          <p className="text-base text-ink">This bill is archived.</p>
          <button
            type="button"
            disabled={patch.isPending}
            onClick={() => archive(false)}
            className={`self-start ${PRIMARY_BUTTON_CLASS}`}
          >
            Restore bill
          </button>
        </>
      ) : (
        <div className="rounded-[26px] bg-white p-3.5">
          <Switch
            label="Fills monthly bills"
            hint={switchHint}
            checked={bill.on}
            onChange={switchTo}
            disabled={patch.isPending}
          />
        </div>
      )}

      <TileFrame title="Paid" tone="white">
        {bill.payments.length === 0 ? (
          <p className="mt-1 text-base text-ink">Not paid in any month yet.</p>
        ) : (
          <ul className="mt-1">
            {bill.payments.map((payment) => (
              <li
                key={payment.transactionId}
                className="flex min-h-14 items-center justify-between gap-3 border-b border-ink/10 py-2 last:border-b-0"
              >
                <span className="min-w-0">
                  <span className="block text-base font-medium text-ink">{formatMonthYear(payment.month)}</span>
                  <span className="block text-sm text-ink/72">
                    {formatDay(payment.date)}
                    {accountName(payment.accountId) !== null && ` from ${accountName(payment.accountId)}`}
                  </span>
                </span>
                <span className="num shrink-0 text-base text-ink">
                  {formatMoney(Math.abs(payment.amountMinor), payment.currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </TileFrame>

      {!bill.archived && (
        <button
          type="button"
          disabled={patch.isPending}
          onClick={() => archive(true)}
          className={`self-start ${SECONDARY_BUTTON_CLASS}`}
        >
          Archive bill
        </button>
      )}
      <BillSheet open={editing} bill={bill} onClose={() => setEditing(false)} />
    </>
  );
}
