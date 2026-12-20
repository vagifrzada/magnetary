import { formatMoney, type BillDetailView, type BillView } from '@magnetary/shared';
import { useId, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  ArchiveIcon,
  CardIconButton,
  CARD_ACTIONS_CLASS,
  PencilIcon,
  RestoreIcon,
} from '../../../components/CardActions';
import { BackLink, LoadError, SkeletonRows } from '../../../components/parts';
import { Switch } from '../../../components/Switch';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { formatDay, formatMonthYear } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { scheduleLabel, startsLabel, withStart } from '../../../lib/schedule';
import { useToday } from '../../../lib/useToday';
import { useAllAccounts, useAllCategories } from '../../money/public';
import { billArchivedMessage, BillSheet } from '../BillSheet';
import { useBill, usePatchBill } from '../hooks';
import { formatBillAmount } from '../BillFields';
import { messages } from './messages';

/** The server's own reason when the bill was archived meanwhile (on another device), else the usual advice. */
const failure = (error: unknown, fallback: string) =>
  error instanceof ApiError && error.code === 'bill_archived' ? billArchivedMessage() : fallback;

/** An unknown bill answers 404, and an id that is not even a bill id (a mistyped address) answers 400. */
const NOT_A_BILL = [400, 404];

/** One bill: what it costs, when it repeats, whether it joins each month, and every month it was paid. */
export function BillPage() {
  const t = useT(messages);
  const { id = '' } = useParams();
  const bill = useBill(id);

  return (
    <div className="flex flex-col gap-4">
      <BackLink to="/expenses/bills">{t.bills}</BackLink>
      {bill.data ? (
        <BillDetailPage bill={bill.data} />
      ) : bill.isError ? (
        bill.error instanceof ApiError && NOT_A_BILL.includes(bill.error.status) ? (
          <p className="text-base text-ink">{t.notFound}</p>
        ) : (
          <LoadError message={t.billFailed} onRetry={() => void bill.refetch()} retrying={bill.isFetching} />
        )
      ) : (
        <SkeletonRows count={3} />
      )}
    </div>
  );
}

function BillDetailPage({ bill }: { bill: BillDetailView }) {
  const t = useT(messages);
  const today = useToday().date;
  const navigate = useNavigate();
  const toast = useToast();
  const patch = usePatchBill();
  const categories = useAllCategories();
  const accounts = useAllAccounts();
  const [editing, setEditing] = useState(false);
  const paidId = useId();

  const starts = startsLabel(bill.activeFrom, today);
  const switchHint = !bill.on ? t.switchOnHint : starts !== null ? `${starts}.` : t.joinsHint;
  const category = categories.data?.find((candidate) => candidate.id === bill.categoryId)?.name;
  // Null until the accounts are known, so an active account is never called archived while they load; undefined when
  // the account is not among them.
  const accountName = (accountId: string): string | null | undefined =>
    accounts.isPending ? null : accounts.data?.find((account) => account.id === accountId)?.name;

  function switchTo(on: boolean) {
    patch.mutate(
      { id: bill.id, patch: { on } },
      {
        onSuccess: (view: BillView) => toast(on ? withStart(t.switchedOn, view.activeFrom, today) : t.switchedOff),
        onError: (error) => toast(failure(error, t.switchFailed), 'error'),
      },
    );
  }

  function archive(archived: boolean) {
    patch.mutate(
      { id: bill.id, patch: { archived } },
      {
        onSuccess: (view: BillView) => {
          toast(archived ? t.archived : withStart(t.restored, view.activeFrom, today));
          if (archived) void navigate('/expenses/bills');
        },
        onError: (error) => toast(failure(error, archived ? t.archiveFailed : t.restoreFailed), 'error'),
      },
    );
  }

  return (
    <>
      <header
        aria-label={t.details}
        role="region"
        className={`rounded-[30px] px-[18px] py-4 text-ink ${bill.archived ? 'bg-track' : 'bg-white'}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl leading-tight font-extrabold [overflow-wrap:anywhere]">{bill.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-ink/72">
              {scheduleLabel(bill.schedule)}
              {category && <span className="rounded-full bg-mist px-2 py-0.5 font-bold text-ink">{category}</span>}
            </p>
          </div>
          <div className={CARD_ACTIONS_CLASS}>
            {bill.archived ? (
              <CardIconButton label={t.restore(bill.name)} disabled={patch.isPending} onClick={() => archive(false)}>
                <RestoreIcon />
              </CardIconButton>
            ) : (
              <>
                <CardIconButton label={t.edit(bill.name)} onClick={() => setEditing(true)}>
                  <PencilIcon />
                </CardIconButton>
                <CardIconButton label={t.archive(bill.name)} disabled={patch.isPending} onClick={() => archive(true)}>
                  <ArchiveIcon />
                </CardIconButton>
              </>
            )}
          </div>
        </div>
        <p className="num mt-3 text-[34px] leading-none font-extrabold tracking-[-0.03em] [overflow-wrap:anywhere]">
          {formatBillAmount(bill.amountMinor, bill.currency)}
        </p>
        {bill.accountId === null ? (
          <p className="mt-1 text-sm font-semibold text-ink/72">{t.noDefaultAccount}</p>
        ) : (
          accountName(bill.accountId) !== null && (
            <p className="mt-1 text-sm font-semibold text-ink/72">
              {t.paidFrom(accountName(bill.accountId) ?? undefined)}
            </p>
          )
        )}
        {bill.archived ? (
          <p className="mt-3 border-t border-ink/10 pt-3 text-base text-ink">{t.isArchived}</p>
        ) : (
          <div className="mt-3 border-t border-ink/10 pt-1">
            <Switch
              label={t.fillsMonthlyBills}
              hint={switchHint}
              checked={bill.on}
              onChange={switchTo}
              disabled={patch.isPending}
            />
          </div>
        )}
      </header>

      <section aria-labelledby={paidId} className="rounded-[26px] bg-white p-5">
        <h2 id={paidId} className="text-lg leading-tight font-extrabold text-ink">
          {t.paid}
        </h2>
        {bill.payments.length === 0 ? (
          <p className="mt-2 text-base text-ink">{t.notPaid}</p>
        ) : (
          <ul className="mt-2">
            {bill.payments.map((payment) => (
              <li
                key={payment.transactionId}
                className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-b border-ink/10 py-2 last:border-b-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8rem]"
              >
                <span className="text-base font-medium text-ink">{formatMonthYear(payment.month)}</span>
                <span className="col-start-1 text-sm text-ink/72 lg:col-start-auto">
                  {t.paymentLine(formatDay(payment.date), accountName(payment.accountId))}
                </span>
                <span className="num row-span-2 col-start-2 row-start-1 text-right text-base text-ink lg:col-start-3 lg:row-span-1">
                  {formatMoney(Math.abs(payment.amountMinor), payment.currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <BillSheet open={editing} bill={bill} onClose={() => setEditing(false)} />
    </>
  );
}
