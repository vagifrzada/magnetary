import {
  formatMoney,
  fromMinor,
  monthOf,
  nextPeriod,
  previousPeriod,
  type AccountView,
  type DisplayCurrency,
  type TransactionView,
} from '@magnetary/shared';
import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { CardIconButton, CARD_ACTIONS_CLASS, PencilIcon, TrashIcon } from '../../../components/CardActions';
import { TILE_PILL_CLASS } from '../../../components/formControls';
import { BackLink, LoadError, SkeletonRows } from '../../../components/parts';
import { PeriodSwitcher } from '../../../components/PeriodSwitcher';
import { useToast } from '../../../components/Toast';
import { useCurrency } from '../../../lib/currency';
import { tr, useT } from '../../../lib/i18n';
import { formatDayHeading, formatMonthName, formatMonthYear, formatSignedMoney } from '../../../lib/format';
import { useToday } from '../../../lib/useToday';
import { useAllCategories } from '../hooks';
import { transactionLabel, type Lookups } from '../transactions/describe';
import { useAccountTransactions, useTransactions } from '../transactions/hooks';
import { TransactionForm } from '../transactions/TransactionForm';
import { dayBalances, groupByDay, monthTotals, rowsOfMonth, type DayGroup } from './activity';
import { BalanceChart } from './BalanceChart';
import { archiveError, typeLabel } from './describe';
import { DeleteAccountDialog } from './DeleteAccountDialog';
import { EditAccountSheet } from './EditAccountSheet';
import { useAccountsList, useArchiveAccount } from './hooks';
import { messages } from './messages';
import { NoteChip } from '../../../components/NoteChip';
import { RowChips } from '../transactions/RowChips';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The balance steps down a size past this many characters, so a long one still fits a 390 px phone. */
const LONG_BALANCE = 11;

/** One bank or cash account: its balance, the month's money in and out, the balance day by day and the month's rows. */
export function AccountPage() {
  const t = useT(messages);
  const { id = '' } = useParams();
  const { currency } = useCurrency();
  const list = useAccountsList(currency);
  const account = list.data?.accounts.find((candidate) => candidate.id === id);

  return (
    <div aria-busy={list.isPending || undefined} className="flex flex-col gap-3">
      <BackLink to="/accounts">{t.accounts}</BackLink>
      {list.data === undefined ? (
        list.isError ? (
          <LoadError message={t.loadAccountFailed} onRetry={() => void list.refetch()} retrying={list.isFetching} />
        ) : (
          <SkeletonRows count={3} />
        )
      ) : account === undefined ? (
        <p className="rounded-[26px] bg-white p-3.5 text-base text-ink">{t.noSuchAccount}</p>
      ) : (
        <AccountBody account={account} accounts={list.data.accounts} displayCurrency={list.data.currency} />
      )}
    </div>
  );
}

type AccountBodyProps = {
  account: AccountView;
  /** Every account, where a transfer's other side is looked for. */
  accounts: AccountView[];
  /** The currency `displayMinor` is in. */
  displayCurrency: DisplayCurrency;
};

function AccountBody({ account, accounts, displayCurrency }: AccountBodyProps) {
  const t = useT(messages);
  const today = useToday().date;
  const currentMonth = monthOf(today);
  const [params, setParams] = useSearchParams();
  const asked = params.get('month');
  const month = asked !== null && MONTH.test(asked) && asked <= currentMonth ? asked : currentMonth;

  const all = useAccountTransactions(account.id);
  // A transfer's other side is another account's row, so the month's transfers are looked up apart.
  const transfers = useTransactions({ month, kind: 'transfer' }, displayCurrency);
  const categories = useAllCategories();
  const [selected, setSelected] = useState<TransactionView | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const monthRows = useMemo(() => (all.data ? rowsOfMonth(all.data, month) : undefined), [all.data, month]);
  const totals = useMemo(() => (monthRows ? monthTotals(monthRows) : undefined), [monthRows]);
  const days = useMemo(
    () => (all.data ? dayBalances(all.data, account.balanceMinor, month, today) : []),
    [all.data, account.balanceMinor, month, today],
  );
  const groups = useMemo(() => (monthRows ? groupByDay(monthRows) : []), [monthRows]);

  const failed = [all, categories].filter((query) => query.isError);
  const transfersSettled = transfers.data !== undefined || transfers.isError;
  const lookups: Lookups | null =
    monthRows && categories.data && transfersSettled
      ? { accounts, categories: categories.data, rows: [...monthRows, ...(transfers.data ?? [])] }
      : null;

  function setMonth(next: string) {
    setParams(next === currentMonth ? {} : { month: next }, { replace: true });
  }

  function open(transaction: TransactionView) {
    setSelected(transaction);
    setSheetOpen(true);
  }

  return (
    <>
      <AccountHeader account={account} displayCurrency={displayCurrency} />

      <div className="flex justify-end">
        <PeriodSwitcher
          label={formatMonthYear(month)}
          previousLabel={t.previousMonth}
          nextLabel={t.nextMonth}
          onPrevious={() => setMonth(previousPeriod('month', month))}
          onNext={() => setMonth(nextPeriod('month', month))}
          nextDisabled={month >= currentMonth}
        />
      </div>

      {failed.length > 0 ? (
        <LoadError
          message={t.loadTransactionsFailed}
          onRetry={() => failed.forEach((query) => void query.refetch())}
          retrying={failed.some((query) => query.isFetching)}
        />
      ) : totals === undefined || lookups === null ? (
        <SkeletonRows count={3} />
      ) : (
        <>
          <section aria-labelledby="account-month" className="rounded-[26px] bg-white p-3.5">
            <h2 id="account-month" className="text-xs font-semibold text-ink/72">
              {t.monthInNumbers(formatMonthName(month))}
            </h2>
            <dl className="mt-2 grid grid-cols-3 gap-x-3">
              <Figure name={t.moneyIn} minor={totals.inMinor} account={account} tone="text-teal" />
              <Figure name={t.moneyOut} minor={totals.outMinor} account={account} tone="text-ink" />
              <Figure
                name={t.netChange}
                minor={totals.netMinor}
                account={account}
                tone={totals.netMinor < 0 ? 'text-pomegranate' : 'text-ink'}
                signed
              />
            </dl>
          </section>

          <BalanceChart days={days} currency={account.currency} />

          {groups.length === 0 ? (
            <p className="rounded-[26px] bg-white p-3.5 text-base text-ink">
              {t.noTransactions(month === currentMonth ? null : formatMonthName(month))}
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              {groups.map((group) => (
                <Day key={group.date} group={group} account={account} lookups={lookups} onOpen={open} />
              ))}
            </div>
          )}
        </>
      )}

      <TransactionForm
        open={sheetOpen}
        transaction={selected}
        label={selected && lookups ? rowLabel(selected, lookups) : ''}
        account={account}
        categories={categories.data ?? []}
        onClose={() => setSheetOpen(false)}
      />
    </>
  );
}

/** A row's headline: the Transactions page's, except that a correction is the balance being set. */
function rowLabel(row: TransactionView, lookups: Lookups): string {
  return row.kind === 'correction' ? tr(messages).balanceSet : transactionLabel(row, lookups);
}

function Figure({
  name,
  minor,
  account,
  tone,
  signed = false,
}: {
  name: string;
  minor: number;
  account: AccountView;
  tone: string;
  signed?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-ink/72">{name}</dt>
      <dd className={`num text-base font-bold wrap-anywhere ${tone}`}>
        {signed ? formatSignedMoney(minor, account.currency) : formatMoney(minor, account.currency)}
      </dd>
    </div>
  );
}

/** The name and the balance, with the same pencil, trash and Archive as the account's card on Accounts. */
function AccountHeader({ account, displayCurrency }: { account: AccountView; displayCurrency: DisplayCurrency }) {
  const t = useT(messages);
  const navigate = useNavigate();
  const toast = useToast();
  const archive = useArchiveAccount();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const balance = formatMoney(account.balanceMinor, account.currency);
  const converted =
    account.currency !== displayCurrency && account.displayMinor !== undefined
      ? formatMoney(account.displayMinor, displayCurrency)
      : null;

  function changeArchived(archivedNow: boolean) {
    archive.mutate(
      { id: account.id, archived: archivedNow },
      { onSuccess: () => toast(archivedNow ? t.accountArchived : t.accountUnarchived) },
    );
  }

  return (
    <header className={`rounded-[30px] px-[18px] py-4 text-ink ${account.archived ? 'bg-track' : 'bg-white'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl leading-tight font-extrabold break-words">{account.name}</h1>
          <p className="mt-1 flex items-center gap-2 text-xs font-semibold text-ink/72">
            {typeLabel(account.type)}
            <span className="rounded-full bg-mist px-2 py-0.5 font-bold text-ink">{account.currency}</span>
            {account.archived && <span>{t.archived}</span>}
          </p>
        </div>
        <div className={CARD_ACTIONS_CLASS}>
          {!account.archived && (
            <CardIconButton label={t.edit(account.name)} onClick={() => setEditOpen(true)}>
              <PencilIcon />
            </CardIconButton>
          )}
          <CardIconButton label={t.remove(account.name)} onClick={() => setDeleteOpen(true)}>
            <TrashIcon />
          </CardIconButton>
        </div>
      </div>
      <p
        className={`num mt-3 leading-none font-extrabold tracking-[-0.03em] wrap-anywhere ${
          balance.length <= LONG_BALANCE ? 'text-[44px]' : 'text-[34px]'
        } ${account.balanceMinor < 0 ? 'text-pomegranate' : 'text-ink'}`}
      >
        {balance}
      </p>
      {converted && <p className="num mt-1 text-sm font-semibold text-ink/72">{converted}</p>}
      {(account.archived || account.balanceMinor === 0) && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={archive.isPending}
            onClick={() => changeArchived(!account.archived)}
            className={TILE_PILL_CLASS}
          >
            {account.archived ? t.unarchive : t.archive}
          </button>
        </div>
      )}
      {archive.isError && (
        <p role="alert" className="mt-2 text-sm text-pomegranate">
          {archiveError(archive.error, archive.variables?.archived ? 'archive' : 'unarchive')}
        </p>
      )}
      <EditAccountSheet account={editOpen && !account.archived ? account : null} onClose={() => setEditOpen(false)} />
      <DeleteAccountDialog
        account={deleteOpen ? account : null}
        onClose={() => setDeleteOpen(false)}
        onDeleted={() => void navigate('/accounts')}
      />
    </header>
  );
}

function Day({
  group,
  account,
  lookups,
  onOpen,
}: {
  group: DayGroup;
  account: AccountView;
  lookups: Lookups;
  onOpen: (transaction: TransactionView) => void;
}) {
  const headingId = `account-day-${group.date}`;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 px-1 text-xs font-semibold text-ink/72">
        <h2 id={headingId}>{formatDayHeading(group.date)}</h2>
        <span className="num">{formatSignedMoney(group.netMinor, account.currency)}</span>
      </div>
      <ul aria-labelledby={headingId} className="divide-y divide-ink/10 rounded-[26px] bg-white p-1.5">
        {group.rows.map((row) => (
          <li key={row.id}>
            <Row row={row} lookups={lookups} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What a row adds beside its headline: a correction's balance before and after, the tags, the note, the other currency. */
function Details({ row, lookups }: { row: TransactionView; lookups: Lookups }) {
  const t = useT(messages);
  return (
    <span className="flex flex-wrap gap-x-3 text-sm text-ink/72">
      {row.billId !== null && <span>{t.bill}</span>}
      {row.kind === 'correction' && row.balanceBeforeMinor !== undefined && (
        <span className="num">
          {formatMoney(row.balanceBeforeMinor, row.currency)} →{' '}
          {formatMoney(row.balanceBeforeMinor + row.amountMinor, row.currency)}
        </span>
      )}
      <RowChips row={row} categories={lookups.categories} />
      {row.note && <NoteChip>{row.note}</NoteChip>}
      {row.originalAmountMinor !== null && row.originalCurrency !== null && (
        <span className="num">{t.paid(fromMinor(Math.abs(row.originalAmountMinor)), row.originalCurrency)}</span>
      )}
    </span>
  );
}

function Row({
  row,
  lookups,
  onOpen,
}: {
  row: TransactionView;
  lookups: Lookups;
  onOpen: (transaction: TransactionView) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(row)}
      className="flex min-h-16 w-full items-center justify-between gap-4 rounded-[20px] px-2.5 py-2.5 text-left outline-offset-0 focus-visible:outline-2 focus-visible:outline-teal active:bg-mist"
    >
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-base font-semibold text-ink">{rowLabel(row, lookups)}</span>
        <Details row={row} lookups={lookups} />
      </span>
      <span className={`num shrink-0 text-base font-bold ${row.amountMinor > 0 ? 'text-teal' : 'text-ink'}`}>
        {formatMoney(row.amountMinor, row.currency)}
      </span>
    </button>
  );
}
