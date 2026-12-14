import type { CategoryView, MonthBillView, PeriodState } from '@magnetary/shared';
import { useRef, useState, type RefObject } from 'react';
import { useSearchParams } from 'react-router';
import { NoteEditor } from '../../../components/NoteEditor';
import { PlusIcon, SEGMENTED_CLASS, TILE_PILL_CLASS, segmentClass } from '../../../components/formControls';
import { LoadError, SkeletonRows } from '../../../components/parts';
import { TileFrame } from '../../../components/Tile';
import { formatMonthName } from '../../../lib/format';
import { useAllAccounts, useAllCategories } from '../../money/public';
import { useMonth, useSaveMonthNote } from '../hooks';
import { GroupSection } from '../GroupSection';
import { groupByCategory } from '../groups';
import { PayBillSheet } from '../PayBillSheet';
import { MonthBillRow } from './MonthBillRow';
import { OneOffBillSheet } from './OneOffBillSheet';

type MonthBillsTabProps = {
  month: string;
  state: PeriodState;
  today: string;
};

type Status = 'all' | 'unpaid' | 'paid';

const STATUSES: { id: Status; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'unpaid', label: 'To pay' },
  { id: 'paid', label: 'Paid' },
];

/**
 * The list's filters, kept in the address so Back and a refresh keep them: `?show=unpaid|paid` and
 * `?category=<id>`. Changing one replaces the entry instead of adding one.
 */
function useBillFilters() {
  const [params, setParams] = useSearchParams();
  const shown = params.get('show');
  const status: Status = shown === 'unpaid' || shown === 'paid' ? shown : 'all';
  const category = params.get('category') || null;

  function set(changes: { show?: string | null; category?: string | null }) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value === null) next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  }

  return {
    status,
    category,
    setStatus: (next: Status) => set({ show: next === 'all' ? null : next }),
    setCategory: (next: string | null) => set({ category: next }),
    clear: () => set({ show: null, category: null }),
  };
}

/** One month's bills to tick off: stored for this month and the past, previewed for a future one, plus its note. */
export function MonthBillsTab({ month, state, today }: MonthBillsTabProps) {
  const view = useMonth(month);
  const filters = useBillFilters();
  const accounts = useAllAccounts();
  const categories = useAllCategories();
  const [paying, setPaying] = useState<MonthBillView | null>(null);
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const bills = view.data?.bills;
  const monthName = formatMonthName(month);
  const accountNames = new Map(accounts.data?.map((account) => [account.id, account.name]));
  const paidCount = bills?.filter((bill) => bill.paid !== null).length ?? 0;
  const categoryList = categories.data ?? [];
  const groups = bills ? groupByCategory(bills, categoryList) : [];
  // A category that no longer has bills this month shows nothing, rather than quietly showing them all.
  const shown = bills?.filter(
    (bill) =>
      (filters.status === 'all' || (filters.status === 'paid') === (bill.paid !== null)) &&
      (filters.category === null || bill.categoryId === filters.category),
  );
  const filtered = filters.status !== 'all' || filters.category !== null;

  return (
    <div className="flex flex-col gap-4">
      {bills && bills.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Show" className={SEGMENTED_CLASS}>
            {STATUSES.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={filters.status === option.id}
                onClick={() => filters.setStatus(option.id)}
                className={segmentClass(filters.status === option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
          {groups.length > 1 && (
            <div role="group" aria-label="Category" className={SEGMENTED_CLASS}>
              <button
                type="button"
                aria-pressed={filters.category === null}
                onClick={() => filters.setCategory(null)}
                className={segmentClass(filters.category === null)}
              >
                Every category
              </button>
              {groups.map((section) => (
                <button
                  key={section.categoryId}
                  type="button"
                  aria-pressed={filters.category === section.categoryId}
                  onClick={() => filters.setCategory(section.categoryId)}
                  className={segmentClass(filters.category === section.categoryId)}
                >
                  {section.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <TileFrame
        title={`${monthName} bills`}
        titleStyle="heading"
        tone="white"
        className="!p-5"
        aside={bills && bills.length > 0 ? `${paidCount} of ${bills.length} paid` : undefined}
        busy={view.isPending}
      >
        {bills?.some((bill) => bill.preview) && (
          <p className="pt-3 text-sm text-ink/72">Preview: these bills join {monthName} when it starts.</p>
        )}
        {/* Rows sit 8 px in from their own edge, so the list steps out to line them up with the title. */}
        <div className="-mx-2 mt-2">
          {bills ? (
            bills.length === 0 ? (
              <p className="px-2 py-3 text-sm">
                {state === 'past'
                  ? `No bills were listed for ${monthName}.`
                  : `No bills due in ${monthName}. Add one for this month, or set up the ones you pay every month in All bills.`}
              </p>
            ) : (
              <MonthBillList
                bills={shown ?? []}
                categories={categoryList}
                month={month}
                today={today}
                accountNames={accountNames}
                onPay={setPaying}
                addButton={addButton}
                filtered={filtered}
                onClear={filters.clear}
              />
            )
          ) : view.isError ? (
            <LoadError
              message="Couldn’t load this month’s bills."
              onRetry={() => void view.refetch()}
              retrying={view.isFetching}
            />
          ) : (
            <SkeletonRows count={4} />
          )}
        </div>
        <div className="-mx-2 mt-1 flex flex-wrap items-center gap-2 px-2">
          <button ref={addButton} type="button" onClick={() => setAdding(true)} className={TILE_PILL_CLASS}>
            <PlusIcon />
            Add a bill for {monthName}
          </button>
        </div>
      </TileFrame>
      {view.data && (
        <section aria-label="Note" className="rounded-[26px] bg-white p-5">
          <MonthNote key={month} month={month} saved={view.data.note} />
        </section>
      )}
      <PayBillSheet bill={paying} month={month} onClose={() => setPaying(null)} />
      <OneOffBillSheet month={month} open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

type MonthBillListProps = {
  bills: MonthBillView[];
  categories: CategoryView[];
  month: string;
  today: string;
  accountNames: Map<string, string>;
  onPay: (bill: MonthBillView) => void;
  addButton: RefObject<HTMLButtonElement | null>;
  filtered: boolean;
  onClear: () => void;
};

/** The bills the filters let through, under their spending categories. */
function MonthBillList({
  bills,
  categories,
  month,
  today,
  accountNames,
  onPay,
  addButton,
  filtered,
  onClear,
}: MonthBillListProps) {
  if (bills.length === 0) {
    return (
      <div className="flex flex-wrap items-center gap-3 px-2 py-3">
        <p className="text-sm">{filtered ? 'No bills match these filters.' : 'No bills.'}</p>
        {filtered && (
          <button type="button" onClick={onClear} className={TILE_PILL_CLASS}>
            Show all bills
          </button>
        )}
      </div>
    );
  }
  return (
    <div>
      {groupByCategory(bills, categories).map((section) => (
        <GroupSection key={section.categoryId} label={section.label} count={section.items.length}>
          {section.items.map((bill) => (
            // Preview ids repeat from month to month, so a row's own state never moves to another month.
            <li key={`${month}:${bill.id}`}>
              <MonthBillRow
                bill={bill}
                month={month}
                today={today}
                paidFrom={bill.paid ? accountNames.get(bill.paid.accountId) : undefined}
                onPay={onPay}
                addButton={addButton}
              />
            </li>
          ))}
        </GroupSection>
      ))}
    </div>
  );
}

/** The month's note. It saves through its own month's mutation, so a save that waits as the month changes still goes to the month it was written in. */
function MonthNote({ month, saved }: { month: string; saved: string }) {
  const saveNote = useSaveMonthNote(month);
  return (
    <NoteEditor
      saved={saved}
      placeholder="Anything to remember this month"
      heading={<h2 className="text-base font-extrabold text-ink">Note</h2>}
      onSave={(body, options) => saveNote.mutate({ body, keepalive: options?.keepalive })}
    />
  );
}
