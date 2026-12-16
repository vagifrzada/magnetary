import {
  formatMoney,
  fromMinor,
  TX_KINDS,
  type DisplayCurrency,
  type TransactionView,
  type TxKind,
} from '@magnetary/shared';
import { useId, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Select, TILE_PILL_CLASS } from '../../../components/formControls';
import { useCurrency } from '../../../lib/currency';
import { formatDayHeading, formatMonthName, formatMonthYear } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { useAllAccounts, useAllCategories, useTags } from '../hooks';
import { useToday } from '../../../lib/useToday';
import { LoadError } from '../../../components/parts';
import { useWallets } from '../../crypto/public';
import { kindOptions, transactionEmoji, transactionLabel, walletAsAccount, type Lookups } from './describe';
import { useTransactions, type TransactionFilters } from './hooks';
import { messages } from './messages';
import { TransactionForm } from './TransactionForm';
import { NoteChip } from '../../../components/NoteChip';
import { RowChips } from './RowChips';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ('2026-01', -1) → '2025-12' */
function shiftMonth(month: string, by: number): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  const index = year * 12 + (number - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** The month and filters kept in the address, so a refresh or a shared link shows the same list. */
function readFilters(params: URLSearchParams, currentMonth: string): TransactionFilters {
  const month = params.get('month');
  const accountId = params.get('accountId');
  const categoryId = params.get('categoryId');
  const tagId = params.get('tagId');
  const kind = params.get('kind');
  return {
    month: month !== null && MONTH.test(month) ? month : currentMonth,
    accountId: accountId !== null && ID.test(accountId) ? accountId : undefined,
    categoryId: categoryId !== null && ID.test(categoryId) ? categoryId : undefined,
    tagId: tagId !== null && ID.test(tagId) ? tagId : undefined,
    kind: TX_KINDS.find((candidate) => candidate === kind),
  };
}

function writeFilters(filters: TransactionFilters, currentMonth: string): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.month !== currentMonth) params.set('month', filters.month);
  if (filters.accountId) params.set('accountId', filters.accountId);
  if (filters.categoryId) params.set('categoryId', filters.categoryId);
  if (filters.tagId) params.set('tagId', filters.tagId);
  if (filters.kind) params.set('kind', filters.kind);
  return params;
}

/** One month of money in and out, by day, newest first. A tap opens a row. */
export function TransactionsPage() {
  const t = useT(messages);
  const headingId = useId();
  const currentMonth = useToday().date.slice(0, 7);
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => readFilters(params, currentMonth), [params, currentMonth]);
  const { currency } = useCurrency();
  const list = useTransactions(filters, currency);
  const accounts = useAllAccounts();
  const wallets = useWallets();
  const categories = useAllCategories();
  const tags = useTags();
  const [selected, setSelected] = useState<TransactionView | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const hasFilters = Boolean(filters.accountId || filters.categoryId || filters.tagId || filters.kind);
  const failed = [list, accounts, categories].filter((query) => query.isError);
  // Income can be filed into a wallet, which the accounts list leaves out. A wallets list that fails to load is
  // not worth an error here: its rows are then called "Unknown account".
  const walletsSettled = wallets.data !== undefined || wallets.isError;
  const everyAccount = useMemo(
    () => (accounts.data ? [...accounts.data, ...(wallets.data?.wallets ?? []).map(walletAsAccount)] : undefined),
    [accounts.data, wallets.data],
  );
  const lookups: Lookups | null =
    list.data && everyAccount && walletsSettled && categories.data
      ? { accounts: everyAccount, categories: categories.data, rows: list.data }
      : null;

  function setFilters(next: Partial<TransactionFilters>) {
    setParams(writeFilters({ ...filters, ...next }, currentMonth), { replace: true });
  }

  function open(transaction: TransactionView) {
    setSelected(transaction);
    setSheetOpen(true);
  }

  return (
    <section
      aria-labelledby={headingId}
      aria-busy={(lookups === null && failed.length === 0) || list.isPlaceholderData || undefined}
      className="flex flex-col gap-4"
    >
      <h1 id={headingId} className="px-1 text-[32px] leading-none font-extrabold tracking-[-0.02em] text-ink">
        {t.transactions}
      </h1>

      <MonthBar month={filters.month} onChange={(month) => setFilters({ month })} />

      <div className="flex flex-wrap gap-2.5">
        <FilterSelect
          label={t.account}
          value={filters.accountId ?? ''}
          onChange={(accountId) => setFilters({ accountId: accountId || undefined })}
          allLabel={t.allAccounts}
          options={(everyAccount ?? []).map((account) => ({
            value: account.id,
            label: account.archived ? t.archivedSuffix(account.name) : account.name,
          }))}
        />
        <FilterSelect
          label={t.category}
          value={filters.categoryId ?? ''}
          onChange={(categoryId) => setFilters({ categoryId: categoryId || undefined })}
          allLabel={t.allCategories}
          options={(categories.data ?? []).map((category) => ({
            value: category.id,
            label: category.archived ? t.archivedSuffix(category.name) : category.name,
          }))}
        />
        {/* Tags only once there are some, or while the address still names one. */}
        {((tags.data?.length ?? 0) > 0 || filters.tagId) && (
          <FilterSelect
            label={t.tags}
            value={filters.tagId ?? ''}
            onChange={(tagId) => setFilters({ tagId: tagId || undefined })}
            allLabel={t.allTags}
            options={(tags.data ?? []).map((tag) => ({ value: tag.id, label: `#${tag.name}` }))}
          />
        )}
        <FilterSelect
          label={t.type}
          value={filters.kind ?? ''}
          onChange={(kind) => setFilters({ kind: (kind as TxKind) || undefined })}
          allLabel={t.allTypes}
          options={kindOptions().map(({ kind, label }) => ({ value: kind, label }))}
        />
      </div>

      {failed.length > 0 ? (
        <LoadError
          message={t.loadFailed}
          onRetry={() => failed.forEach((query) => void query.refetch())}
          retrying={failed.some((query) => query.isFetching)}
        />
      ) : lookups === null ? (
        <ListSkeleton />
      ) : lookups.rows.length === 0 ? (
        <EmptyList
          month={filters.month}
          currentMonth={currentMonth}
          filtered={hasFilters}
          onClear={() => setFilters({ accountId: undefined, categoryId: undefined, tagId: undefined, kind: undefined })}
        />
      ) : (
        <DayGroups rows={lookups.rows} lookups={lookups} currency={currency} onOpen={open} />
      )}

      <TransactionForm
        open={sheetOpen}
        transaction={selected}
        label={selected && lookups ? transactionLabel(selected, lookups) : ''}
        account={everyAccount?.find((account) => account.id === selected?.accountId)}
        categories={categories.data ?? []}
        onClose={() => setSheetOpen(false)}
      />
    </section>
  );
}

const ARROW_BUTTON =
  'grid size-11 place-items-center rounded-full bg-white text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-track';

function MonthBar({ month, onChange }: { month: string; onChange: (month: string) => void }) {
  const t = useT(messages);
  return (
    <div className="flex items-center justify-between">
      <button
        type="button"
        aria-label={t.previousMonth}
        onClick={() => onChange(shiftMonth(month, -1))}
        className={ARROW_BUTTON}
      >
        <Arrow direction="left" />
      </button>
      <span className="text-base font-semibold">{formatMonthYear(month)}</span>
      <button
        type="button"
        aria-label={t.nextMonth}
        onClick={() => onChange(shiftMonth(month, 1))}
        className={ARROW_BUTTON}
      >
        <Arrow direction="right" />
      </button>
    </div>
  );
}

function Arrow({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5">
      <path
        d={direction === 'left' ? 'm12 4-6 6 6 6' : 'm8 4 6 6-6 6'}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type FilterSelectProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  allLabel: string;
  options: { value: string; label: string }[];
};

/** A filter that reads as its own choice ("All accounts"), with a label kept for screen readers. */
function FilterSelect({ label, value, onChange, allLabel, options }: FilterSelectProps) {
  const id = useId();
  return (
    <div className="min-w-36 flex-1">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Select pill id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col rounded-[26px] bg-white p-1.5">
      {['60%', '45%', '52%', '38%'].map((width) => (
        <div key={width} className="flex min-h-16 items-center justify-between gap-6 px-2.5">
          <span className="h-3 rounded-full bg-ink/8" style={{ width }} />
          <span className="h-3 w-16 rounded-full bg-ink/8" />
        </div>
      ))}
    </div>
  );
}

type EmptyListProps = {
  month: string;
  currentMonth: string;
  filtered: boolean;
  onClear: () => void;
};

function EmptyList({ month, currentMonth, filtered, onClear }: EmptyListProps) {
  const t = useT(messages);
  if (filtered) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-[26px] bg-white p-3.5">
        <p className="text-base text-ink">{t.noMatches}</p>
        <button type="button" onClick={onClear} className={TILE_PILL_CLASS}>
          {t.clearFilters}
        </button>
      </div>
    );
  }
  return (
    <p className="rounded-[26px] bg-white p-3.5 text-base text-ink">
      {t.empty(month === currentMonth ? null : formatMonthName(month))}
    </p>
  );
}

type DayGroupsProps = {
  rows: TransactionView[];
  lookups: Lookups;
  currency: DisplayCurrency;
  onOpen: (transaction: TransactionView) => void;
};

/** The rows under their day, in the order the server sent them (newest day first). */
function DayGroups({ rows, lookups, currency, onOpen }: DayGroupsProps) {
  const days = useMemo(() => {
    const groups = new Map<string, TransactionView[]>();
    for (const row of rows) groups.set(row.date, [...(groups.get(row.date) ?? []), row]);
    return [...groups];
  }, [rows]);

  return (
    <div className="flex flex-col gap-4">
      {days.map(([date, dayRows]) => (
        <Day key={date} date={date} rows={dayRows} lookups={lookups} currency={currency} onOpen={onOpen} />
      ))}
    </div>
  );
}

function Day({ date, rows, lookups, currency, onOpen }: DayGroupsProps & { date: string }) {
  const headingId = useId();
  return (
    <div>
      <h2 id={headingId} className="mb-1.5 px-1 text-xs font-semibold text-ink/72">
        {formatDayHeading(date)}
      </h2>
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

type RowProps = {
  row: TransactionView;
  lookups: Lookups;
  currency: DisplayCurrency;
  onOpen: (transaction: TransactionView) => void;
};

function Row({ row, lookups, currency, onOpen }: RowProps) {
  const t = useT(messages);
  const account = lookups.accounts.find((candidate) => candidate.id === row.accountId);
  const showDisplay = row.displayMinor !== undefined && row.currency !== currency;

  return (
    <button
      type="button"
      onClick={() => onOpen(row)}
      className="flex min-h-16 w-full items-center justify-between gap-4 rounded-[20px] px-2.5 py-2.5 text-left outline-offset-0 focus-visible:outline-2 focus-visible:outline-teal active:bg-mist"
    >
      <span className="flex min-w-0 items-center gap-3">
        <span
          aria-hidden="true"
          className={`grid size-10 shrink-0 place-items-center rounded-full text-lg leading-none ${row.kind === 'income' ? 'bg-mint' : 'bg-mist'}`}
        >
          {transactionEmoji(row)}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-base font-semibold text-ink">{transactionLabel(row, lookups)}</span>
          <span className="flex flex-wrap gap-x-3 text-sm text-ink/72">
            <span>{account?.name ?? t.unknownAccount}</span>
            <RowChips row={row} categories={lookups.categories} />
            {row.note && <NoteChip>{row.note}</NoteChip>}
            {row.originalAmountMinor !== null && row.originalCurrency !== null && (
              <span className="num">{t.paid(fromMinor(Math.abs(row.originalAmountMinor)), row.originalCurrency)}</span>
            )}
          </span>
        </span>
      </span>
      <span className="num flex shrink-0 flex-col items-end">
        <span className={`text-base font-bold ${row.amountMinor > 0 ? 'text-teal' : 'text-ink'}`}>
          {formatMoney(row.amountMinor, row.currency)}
        </span>
        {showDisplay && <span className="text-sm text-ink/72">{formatMoney(row.displayMinor!, currency)}</span>}
      </span>
    </button>
  );
}
