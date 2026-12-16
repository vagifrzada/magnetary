import { formatMoney, fromMinor, type DisplayCurrency, type TransactionView } from '@magnetary/shared';
import { useEffect, useId, useMemo, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { LoadError } from '../../components/parts';
import { useCurrency } from '../../lib/currency';
import { formatDayHeading, formatMonthName } from '../../lib/format';
import { useT } from '../../lib/i18n';
import {
  RowChips,
  TransactionForm,
  transactionLabel,
  useAllAccounts,
  useAllCategories,
  useTransactions,
  type Lookups,
} from '../money/public';
import { ExpensesHeader } from './ExpensesHeader';
import { useReloadOnNewDay } from './hooks';
import { messages } from './messages';
import { matchesType, readDay, readType } from './spendingLinks';
import { useExpensesMonth } from './useExpensesMonth';
import { NoteChip } from '../../components/NoteChip';

/** `?category=none` is the expenses that have no category. */
const NO_CATEGORY = 'none';

/** What a row cost in the display currency, as a positive number; undefined without exchange rates. */
const spent = (row: TransactionView) => (row.displayMinor === undefined ? undefined : Math.abs(row.displayMinor));

/** Adds up what the rows cost, or null when one of them has no amount in the display currency. */
function total(rows: TransactionView[]): number | null {
  let sum = 0;
  for (const row of rows) {
    const minor = spent(row);
    if (minor === undefined) return null;
    sum += minor;
  }
  return sum;
}

/** The old `?tab=` addresses go to the page that took each tab's place; the rest is the month's spending. */
export function ExpensesPage() {
  const [params] = useSearchParams();
  const tab = params.get('tab');
  if (tab === 'analytics' || tab === 'bills') {
    const keepMonth = params.get('month');
    const to = tab === 'analytics' ? '/expenses/analytics' : '/expenses/monthly-bills';
    return <Navigate to={`${to}${keepMonth ? `?month=${keepMonth}` : ''}`} replace />;
  }
  return <Spending />;
}

/**
 * Expenses: every expense of one month, bill payments included, by day, newest first, with the month's total and
 * filters kept in the address: a category (`?category=`, `none` for no category), a day (`?day=`) and bills or
 * everyday spending (`?type=bill|everyday`). The total follows them. A tap opens the expense to change or delete it;
 * `?tx=` opens one as soon as the list has loaded (the charts of Analytics link to it).
 */
function Spending() {
  const t = useT(messages);
  const [params, setParams] = useSearchParams();
  const { month, today, setMonth } = useExpensesMonth();
  useReloadOnNewDay(today);
  const { currency } = useCurrency();
  const list = useTransactions({ month, kind: 'expense' }, currency);
  const accounts = useAllAccounts();
  const categories = useAllCategories();
  const [selected, setSelected] = useState<TransactionView | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const headingId = useId();

  const categoryParam = params.get('category') || null;
  const categoryId = categoryParam === NO_CATEGORY ? NO_CATEGORY : categoryParam;
  const day = readDay(params.get('day'), month);
  const type = readType(params.get('type'));
  const txId = params.get('tx');
  const rows = list.data;
  const lookups: Lookups | null =
    rows && accounts.data && categories.data ? { accounts: accounts.data, categories: categories.data, rows } : null;

  // What the day and the type leave of the month; the categories and the total are counted from it.
  const scoped = useMemo(
    () => rows?.filter((row) => (day === null || row.date === day) && matchesType(row, type)),
    [rows, day, type],
  );

  // Each category the scoped rows spent in, biggest first, for the filter. The chosen one stays even when it is empty.
  const byCategory = useMemo(() => {
    if (!scoped || !categories.data) return [];
    const sums = new Map<string, TransactionView[]>();
    for (const row of scoped)
      sums.set(row.categoryId ?? NO_CATEGORY, [...(sums.get(row.categoryId ?? NO_CATEGORY) ?? []), row]);
    if (categoryId !== null && !sums.has(categoryId)) sums.set(categoryId, []);
    return [...sums]
      .map(([id, categoryRows]) => ({
        id,
        name:
          id === NO_CATEGORY
            ? t.noCategory
            : (categories.data.find((category) => category.id === id)?.name ?? t.categoryFallback),
        minor: total(categoryRows),
        count: categoryRows.length,
      }))
      .sort((a, b) => (b.minor ?? 0) - (a.minor ?? 0) || b.count - a.count || a.name.localeCompare(b.name));
  }, [scoped, categories.data, categoryId, t]);

  const shown = scoped?.filter((row) => categoryId === null || (row.categoryId ?? NO_CATEGORY) === categoryId);

  function setFilter(name: 'category' | 'day' | 'type', next: string | null) {
    setParams(
      (current) => {
        const query = new URLSearchParams(current);
        if (next === null) query.delete(name);
        else query.set(name, next);
        return query;
      },
      { replace: true },
    );
  }

  const filtered = categoryId !== null || day !== null || type !== null;
  const activeCategory = byCategory.find((category) => category.id === categoryId)?.name;
  const scope = [
    day === null ? null : formatDayHeading(day),
    activeCategory ?? null,
    type === null ? null : type === 'bill' ? t.billsOnly : t.everydayOnly,
  ].filter((part) => part !== null);

  function open(row: TransactionView) {
    setSelected(row);
    setSheetOpen(true);
  }

  // A link to one expense (`?tx=`) opens it once its month has loaded, then leaves the address as it was.
  useEffect(() => {
    if (txId === null || !rows || list.isPlaceholderData) return;
    const row = rows.find((candidate) => candidate.id === txId);
    if (row) {
      setSelected(row);
      setSheetOpen(true);
    }
    setParams(
      (current) => {
        const query = new URLSearchParams(current);
        query.delete('tx');
        return query;
      },
      { replace: true },
    );
  }, [txId, rows, list.isPlaceholderData, setParams]);

  const failed = [list, accounts, categories].filter((query) => query.isError);

  return (
    <div className="flex flex-col gap-5">
      <ExpensesHeader title={t.expenses} month={month} today={today} setMonth={setMonth} />

      {failed.length > 0 ? (
        <LoadError
          message={t.loadFailed}
          onRetry={() => failed.forEach((query) => void query.refetch())}
          retrying={failed.some((query) => query.isFetching)}
        />
      ) : lookups === null || shown === undefined ? (
        <SpendingSkeleton />
      ) : (
        <>
          <Summary month={month} rows={shown} scope={scope} currency={currency} />
          {(day !== null || type !== null) && (
            <div role="group" aria-label={t.filters} className="flex flex-wrap gap-2">
              {day !== null && (
                <RemovableChip
                  label={formatDayHeading(day)}
                  ariaLabel={t.removeDayFilter(formatDayHeading(day))}
                  onRemove={() => setFilter('day', null)}
                />
              )}
              {type !== null && (
                <RemovableChip
                  label={type === 'bill' ? t.billsOnly : t.everydayOnly}
                  ariaLabel={t.removeTypeFilter(type === 'bill' ? t.billsOnly : t.everydayOnly)}
                  onRemove={() => setFilter('type', null)}
                />
              )}
            </div>
          )}
          {byCategory.length > 1 && (
            <div role="group" aria-label={t.category} className="flex flex-wrap gap-2">
              <Chip active={categoryId === null} onClick={() => setFilter('category', null)} label={t.all} />
              {byCategory.map((category) => (
                <Chip
                  key={category.id}
                  active={categoryId === category.id}
                  onClick={() => setFilter('category', category.id)}
                  label={category.name}
                  amount={category.minor === null ? undefined : formatMoney(category.minor, currency)}
                />
              ))}
            </div>
          )}
          <section aria-labelledby={headingId} className="flex flex-col gap-4">
            <h2 id={headingId} className="sr-only">
              {scope.length === 0
                ? t.headingAll(formatMonthName(month))
                : t.headingFiltered(scope.join(', '), formatMonthName(month))}
            </h2>
            {shown.length === 0 ? (
              <p className="rounded-[26px] bg-white p-5 text-base text-ink">
                {rows!.length === 0 ? t.noExpenses(formatMonthName(month)) : filtered ? t.noMatches : t.nothingHere}
              </p>
            ) : (
              <Days rows={shown} lookups={lookups} currency={currency} onOpen={open} />
            )}
          </section>
        </>
      )}

      <TransactionForm
        open={sheetOpen}
        transaction={selected}
        label={selected && lookups ? transactionLabel(selected, lookups) : ''}
        account={accounts.data?.find((account) => account.id === selected?.accountId)}
        categories={categories.data ?? []}
        onClose={() => setSheetOpen(false)}
      />
    </div>
  );
}

/** The month's total in the display currency, how many expenses made it, and how many of them were bills. */
function Summary({
  month,
  rows,
  scope,
  currency,
}: {
  month: string;
  rows: TransactionView[];
  /** What the filters leave of the month, in words; empty for the whole month. */
  scope: string[];
  currency: DisplayCurrency;
}) {
  const t = useT(messages);
  const sum = total(rows);
  const bills = rows.filter((row) => row.billId !== null).length;
  return (
    <div className="tile-dark rounded-[30px] bg-teal p-6 text-white">
      <p className="text-xs font-semibold text-white/75">
        {t.spentIn(formatMonthName(month))}
        {scope.length > 0 && ` · ${scope.join(' · ')}`}
      </p>
      <p className="num mt-1 text-[44px] leading-none font-extrabold tracking-[-0.02em]">
        {sum === null ? '—' : formatMoney(sum, currency)}
      </p>
      <p className="mt-3 text-sm text-white/75">
        {t.expenseCount(<span className="num num-public">{rows.length}</span>, rows.length)}
        {bills > 0 && t.billsAmong(<span className="num num-public">{bills}</span>, bills)}
        {sum === null && t.addRates}
      </p>
    </div>
  );
}

function Chip({
  active,
  onClick,
  label,
  amount,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  amount?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal ${
        active ? 'bg-ink text-white' : 'bg-white text-ink'
      }`}
    >
      {label}
      {amount !== undefined && <span className={`num ${active ? 'text-white/75' : 'text-ink/72'}`}>{amount}</span>}
    </button>
  );
}

/** A filter that came with the address; it is cleared with its ×. */
function RemovableChip({ label, ariaLabel, onRemove }: { label: string; ariaLabel: string; onRemove: () => void }) {
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={ariaLabel}
      className="inline-flex min-h-10 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-white outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
    >
      {label}
      <span aria-hidden="true" className="text-base leading-none">
        ×
      </span>
    </button>
  );
}

type DaysProps = {
  rows: TransactionView[];
  lookups: Lookups;
  currency: DisplayCurrency;
  onOpen: (row: TransactionView) => void;
};

/** The rows under their day, newest day first, each day with what it cost. */
function Days({ rows, lookups, currency, onOpen }: DaysProps) {
  const days = useMemo(() => {
    const groups = new Map<string, TransactionView[]>();
    for (const row of rows) groups.set(row.date, [...(groups.get(row.date) ?? []), row]);
    return [...groups].sort(([a], [b]) => b.localeCompare(a));
  }, [rows]);

  return (
    <>
      {days.map(([date, dayRows]) => (
        <Day key={date} date={date} rows={dayRows} lookups={lookups} currency={currency} onOpen={onOpen} />
      ))}
    </>
  );
}

function Day({ date, rows, lookups, currency, onOpen }: DaysProps & { date: string }) {
  const headingId = useId();
  const sum = total(rows);
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 px-1">
        <h3 id={headingId} className="text-xs font-semibold text-ink/72">
          {formatDayHeading(date)}
        </h3>
        {sum !== null && <span className="num text-xs font-semibold text-ink/72">{formatMoney(sum, currency)}</span>}
      </div>
      <ul aria-labelledby={headingId} className="divide-y divide-ink/10 rounded-[26px] bg-white p-1.5">
        {rows.map((row) => (
          <li key={row.id}>
            <Row row={row} lookups={lookups} currency={currency} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Row({ row, lookups, currency, onOpen }: { row: TransactionView } & Omit<DaysProps, 'rows'>) {
  const t = useT(messages);
  const account = lookups.accounts.find((candidate) => candidate.id === row.accountId);
  const minor = spent(row);
  const own = formatMoney(Math.abs(row.amountMinor), row.currency);
  return (
    <button
      type="button"
      onClick={() => onOpen(row)}
      className="flex min-h-16 w-full items-center justify-between gap-4 rounded-[20px] px-3 py-2.5 text-left outline-offset-0 focus-visible:outline-2 focus-visible:outline-teal active:bg-mist"
    >
      <span className="flex min-w-0 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-base font-semibold text-ink">{transactionLabel(row, lookups)}</span>
          {row.billId !== null && (
            <span className="shrink-0 rounded-full bg-mist px-2 py-0.5 text-xs font-semibold text-ink">{t.bill}</span>
          )}
        </span>
        <span className="flex min-w-0 flex-wrap gap-x-3 text-sm text-ink/72">
          <span>{account?.name ?? t.unknownAccount}</span>
          <RowChips row={row} categories={lookups.categories} />
          {row.note && <NoteChip>{row.note}</NoteChip>}
          {row.originalAmountMinor !== null && row.originalCurrency !== null && (
            <span className="num">{t.paidIn(fromMinor(Math.abs(row.originalAmountMinor)), row.originalCurrency)}</span>
          )}
        </span>
      </span>
      <span className="num flex shrink-0 flex-col items-end">
        <span className="text-base font-bold text-ink">{minor === undefined ? own : formatMoney(minor, currency)}</span>
        {minor !== undefined && row.currency !== currency && <span className="text-sm text-ink/72">{own}</span>}
      </span>
    </button>
  );
}

function SpendingSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-4">
      <div className="h-36 rounded-[30px] bg-teal/15" />
      <div className="h-10 w-2/3 rounded-full bg-white" />
      <div className="h-40 rounded-[26px] bg-white" />
    </div>
  );
}
