import { formatMoney, fromMinor, monthOf, type DisplayCurrency, type TransactionView } from '@magnetary/shared';
import { useEffect, useId, useMemo, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { SEGMENTED_CLASS, segmentClass } from '../../components/formControls';
import { NoteChip } from '../../components/NoteChip';
import { LoadError } from '../../components/parts';
import { RollingNumber } from '../../components/RollingNumber';
import { useCurrency } from '../../lib/currency';
import { formatDayHeading, formatMonthName, formatWeekday } from '../../lib/format';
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
import { comparisonLabel } from './analytics/text';
import { ExpensesHeader } from './ExpensesHeader';
import { useAnalytics, useReloadOnNewDay } from './hooks';
import { messages } from './messages';
import { spent, total } from './spending/amounts';
import { CategoryBadge, categoryTone } from './spending/categoryTones';
import { DayBars } from './spending/DayBars';
import { WhereItWent } from './spending/WhereItWent';
import { matchesType, readDay, readType, type SpendingType } from './spendingLinks';
import { useExpensesMonth } from './useExpensesMonth';

/** `?category=none` is the expenses that have no category. */
const NO_CATEGORY = 'none';

/** The total steps down a size past this many characters, so `1,234,567.89 ₼` leaves room for the bars. */
const LONG_FIGURE = 12;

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
 * Expenses: every expense of one month, bill payments included, by day, newest first, under the month's total and its
 * days as bars, with the categories beside it. The bars, the categories and All | Everyday | Bills are the filters, kept in the address: a category (`?category=`, `none` for no category), a day (`?day=`) and bills or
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
  // How the month compares with the one before by the same day. The page does without it when it can't load.
  const analytics = useAnalytics(month, currency, month <= monthOf(today));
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

  const inCategory =
    categoryId === null ? null : (row: TransactionView) => (row.categoryId ?? NO_CATEGORY) === categoryId;
  const shown = inCategory === null ? scoped : scoped?.filter(inCategory);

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

  const pace = analytics.data?.currency === currency ? analytics.data.pace : undefined;
  const compared =
    filtered || pace === undefined
      ? null
      : comparisonLabel(pace.spentMinor, pace.lastMonthToDateMinor, pace.comparedTo);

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
          <div className="tile-dark grid gap-x-12 gap-y-5 rounded-[30px] bg-teal p-6 text-white lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center">
            <Summary month={month} rows={shown} scope={scope} currency={currency} compared={compared} />
            {total(rows!) !== null && (
              <DayBars
                month={month}
                rows={rows!.filter((row) => matchesType(row, type))}
                inCategory={inCategory}
                day={day}
                currency={currency}
                onPick={(next) => setFilter('day', next)}
              />
            )}
          </div>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_21.25rem]">
            {byCategory.length > 0 && (
              <div className="lg:order-2 lg:self-stretch">
                <WhereItWent
                  month={month}
                  sums={byCategory}
                  categories={lookups.categories}
                  selected={categoryId}
                  currency={currency}
                  showLimits={day === null && type === null}
                  onPick={(next) => setFilter('category', next)}
                />
              </div>
            )}
            <div className={`flex min-w-0 flex-col gap-3 ${byCategory.length > 0 ? '' : 'lg:col-span-2'}`}>
              {rows!.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <TypeSwitch type={type} onChange={(next) => setFilter('type', next)} />
                  {(day !== null || activeCategory !== undefined) && (
                    <div role="group" aria-label={t.filters} className="flex flex-wrap gap-2">
                      {day !== null && (
                        <RemovableChip
                          label={formatDayHeading(day)}
                          ariaLabel={t.removeDayFilter(formatDayHeading(day))}
                          onRemove={() => setFilter('day', null)}
                        />
                      )}
                      {activeCategory !== undefined && (
                        <RemovableChip
                          label={activeCategory}
                          ariaLabel={t.removeCategoryFilter(activeCategory)}
                          onRemove={() => setFilter('category', null)}
                        />
                      )}
                    </div>
                  )}
                </div>
              )}
              <section aria-labelledby={headingId} className="flex flex-col gap-2.5">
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
            </div>
          </div>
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
  compared,
}: {
  month: string;
  rows: TransactionView[];
  /** What the filters leave of the month, in words; empty for the whole month. */
  scope: string[];
  currency: DisplayCurrency;
  /** The month against the one before, in words; null when there is nothing to compare. */
  compared: string | null;
}) {
  const t = useT(messages);
  const sum = total(rows);
  const bills = rows.filter((row) => row.billId !== null).length;
  return (
    <div className="min-w-0 lg:max-w-80 lg:min-w-60">
      <p className="text-xs font-semibold text-white/75">
        {t.spentIn(formatMonthName(month))}
        {scope.length > 0 && ` · ${scope.join(' · ')}`}
      </p>
      <p
        className={`mt-1 leading-none font-extrabold tracking-[-0.02em] whitespace-nowrap ${
          sum !== null && formatMoney(sum, currency).length > LONG_FIGURE ? 'text-[34px]' : 'text-[44px]'
        }`}
      >
        {sum === null ? '—' : <RollingNumber minor={sum} currency={currency} />}
      </p>
      <p className="mt-3 text-sm text-white/75">
        {t.expenseCount(<span className="num num-public">{rows.length}</span>, rows.length)}
        {bills > 0 && t.billsAmong(<span className="num num-public">{bills}</span>, bills)}
        {sum === null && t.addRates}
      </p>
      {compared !== null && (
        <p className="mt-3.5">
          <span className="inline-block rounded-full bg-mint px-2.5 py-1 text-xs font-bold text-teal">{compared}</span>
        </p>
      )}
    </div>
  );
}

/** Everything, everyday spending only or bill payments only. */
function TypeSwitch({ type, onChange }: { type: SpendingType | null; onChange: (type: SpendingType | null) => void }) {
  const t = useT(messages);
  const options = [
    { value: null, label: t.all },
    { value: 'everyday', label: t.everyday },
    { value: 'bill', label: t.pageBills },
  ] as const;
  return (
    <div role="group" aria-label={t.show} className={SEGMENTED_CLASS}>
      {options.map(({ value, label }) => (
        <button
          key={label}
          type="button"
          aria-pressed={type === value}
          onClick={() => onChange(value)}
          className={segmentClass(type === value)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** A chosen day or category; it is cleared with its ×. */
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
    <div className="rounded-[26px] bg-white p-1.5 sm:grid sm:grid-cols-[5rem_minmax(0,1fr)] xl:grid-cols-[6rem_minmax(0,1fr)]">
      {/* The date is a margin of its own, as in a diary; on a phone it is a line over the rows. */}
      <div className="flex items-baseline gap-1.5 px-3 pt-2.5 text-xs text-ink/72 sm:flex-col sm:gap-1 sm:py-3 sm:pr-0">
        <h3 id={headingId} className="contents">
          <span className="sr-only">{formatDayHeading(date)}</span>
          <span
            aria-hidden="true"
            className="num num-public text-[26px] leading-none font-extrabold tracking-[-0.02em] text-ink"
          >
            {Number(date.slice(8))}
          </span>
          <span aria-hidden="true">{formatWeekday(date)}</span>
        </h3>
        {sum !== null && rows.length > 1 && <span className="num ml-auto sm:ml-0">{formatMoney(sum, currency)}</span>}
      </div>
      <ul aria-labelledby={headingId}>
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
  const label = transactionLabel(row, lookups);
  return (
    <button
      type="button"
      onClick={() => onOpen(row)}
      className="flex min-h-16 w-full items-center gap-3 rounded-[20px] px-3 py-2.5 text-left outline-offset-0 focus-visible:outline-2 focus-visible:outline-teal active:bg-mist"
    >
      <CategoryBadge name={label} tone={categoryTone(row.categoryId, lookups.categories)} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-base font-semibold text-ink">{label}</span>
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
      <div className="h-56 rounded-[30px] bg-teal/15" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem] xl:grid-cols-[minmax(0,1fr)_21.25rem]">
        <div className="h-72 rounded-[26px] bg-white" />
        <div className="h-72 rounded-[26px] bg-white" />
      </div>
    </div>
  );
}
