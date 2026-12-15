import {
  formatMoney,
  isActiveIn,
  monthOf,
  nextPeriod,
  occurrenceIn,
  type AccountView,
  type BillView,
  type DisplayCurrency,
  type MonthBillView,
} from '@magnetary/shared';
import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArchivedGroup } from '../../../components/ArchivedGroup';
import { ArchiveIcon, CardIconButton, PencilIcon, RestoreIcon } from '../../../components/CardActions';
import { PAGE_TITLE_CLASS, PlusIcon, PRIMARY_BUTTON_CLASS, TILE_PILL_CLASS } from '../../../components/formControls';
import { BackLink, LoadError, SkeletonRows } from '../../../components/parts';
import { useToast } from '../../../components/Toast';
import { useCurrency } from '../../../lib/currency';
import { formatDay } from '../../../lib/format';
import { scheduleLabel, startsLabel, withStart } from '../../../lib/schedule';
import { useToday } from '../../../lib/useToday';
import { ApiError } from '../../../lib/api';
import { useAllAccounts, useAllCategories } from '../../money/public';
import { BILL_ARCHIVED, BillSheet } from '../BillSheet';
import { groupByCategory } from '../groups';
import { useBills, useMonth, usePatchBill } from '../hooks';
import { formatBillAmount } from '../BillFields';

const pathOf = (bill: BillView) => `/expenses/bills/${bill.id}`;

/** The bills that add to a month's cost: on, monthly and with an amount (one whose amount varies adds nothing). */
const monthlyFixed = (bills: BillView[]) =>
  bills.filter((bill) => bill.on && bill.schedule.kind === 'monthly' && bill.amountMinor !== null);

/** What the bills that are on cost each month, one figure per currency ("$107.50", "31.00 ₼"); empty when none do. */
function monthlyTotals(bills: BillView[]): string[] {
  const sums = new Map<string, number>();
  for (const bill of monthlyFixed(bills)) sums.set(bill.currency, (sums.get(bill.currency) ?? 0) + bill.amountMinor!);
  return [...sums].map(([currency, minor]) => formatMoney(minor, currency as BillView['currency']));
}

/** The same in the display currency at today's rate; null when nothing counts or a bill has no converted amount. */
function monthlyDisplayTotal(bills: BillView[]): number | null {
  const counted = monthlyFixed(bills);
  if (counted.length === 0 || counted.some((bill) => bill.displayMinor === undefined)) return null;
  return counted.reduce((sum, bill) => sum + bill.displayMinor!, 0);
}

/**
 * The bill that falls due soonest from today on, among those that are on: the first date of each bill in this month
 * (unless this month's is paid) and the months after it, up to a year ahead for a yearly one.
 */
function nextDue(bills: BillView[], today: string, paidIds: Set<string>): { bill: BillView; date: string } | null {
  let best: { bill: BillView; date: string } | null = null;
  for (const bill of bills) {
    if (!bill.on) continue;
    let key = monthOf(today);
    for (let step = 0; step < 13; step++, key = nextPeriod('month', key)) {
      if (!isActiveIn(bill.activeFrom, 'month', key)) continue;
      const date = occurrenceIn(bill.schedule, key);
      if (date === null || date < today) continue;
      if (step === 0 && paidIds.has(bill.id)) continue;
      if (best === null || date < best.date) best = { bill, date };
      break;
    }
  }
  return best;
}

const failure = (error: unknown, fallback: string) =>
  error instanceof ApiError && error.code === 'bill_archived' ? BILL_ARCHIVED : fallback;

/**
 * The columns of a bill row on a desktop: name, schedule, amount, status, switch and actions. A category's header uses
 * the same template, so its total sits over the amounts and every category lines up with the others.
 */
const DESKTOP_COLUMNS = 'lg:grid-cols-[minmax(0,1fr)_12.5rem_8.5rem_7.5rem_2.75rem_5.5rem] lg:gap-x-4';

/**
 * The recurring bills each month's list is built from: a summary (what they cost a month, how many are on, what is
 * due next) over one section per spending category (in the categories' order), each bill with what it costs, when it
 * repeats, where it is paid from and a switch.
 */
export function BillsPage() {
  const { currency } = useCurrency();
  const bills = useBills(true, currency);
  const today = useToday().date;
  // The sections are the categories, and the sheet needs them too, so they load with the list.
  const categories = useAllCategories();
  const accounts = useAllAccounts();
  const month = useMonth(monthOf(today));
  const [adding, setAdding] = useState<{ categoryId?: string } | null>(null);
  const [editing, setEditing] = useState<BillView | null>(null);

  // In each section the ones that are on come first, the off ones after, each in the server's order.
  const unarchived = bills.data?.filter((bill) => !bill.archived);
  const active = unarchived && [...unarchived.filter((bill) => bill.on), ...unarchived.filter((bill) => !bill.on)];
  const archived = bills.data?.filter((bill) => bill.archived) ?? [];
  // Until the categories are known the bills wait with them, so they don't jump from one section into several.
  const ready = active !== undefined && (categories.data !== undefined || categories.isError);
  const groups = ready ? groupByCategory(active, categories.data ?? []) : [];
  const accountNames = new Map(accounts.data?.map((account: AccountView) => [account.id, account.name]));
  const paidIds = new Set(
    month.data?.bills.flatMap((row: MonthBillView) => (row.paid !== null && row.billId !== null ? [row.billId] : [])),
  );

  return (
    <div className="flex flex-col gap-5">
      <BackLink to="/expenses/monthly-bills">Monthly bills</BackLink>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className={`mr-auto ${PAGE_TITLE_CLASS}`}>All bills</h1>
        <button type="button" onClick={() => setAdding({})} className={PRIMARY_BUTTON_CLASS}>
          Add bill
        </button>
      </div>

      {ready && active.length > 0 && <Summary bills={active} today={today} paidIds={paidIds} currency={currency} />}

      <section aria-label="Bills by category" aria-busy={bills.isPending || undefined}>
        {!ready ? (
          <div className="rounded-[26px] bg-white p-5">
            {bills.isError ? (
              <LoadError
                message="Couldn’t load your bills."
                onRetry={() => void bills.refetch()}
                retrying={bills.isFetching}
              />
            ) : (
              <SkeletonRows count={3} />
            )}
          </div>
        ) : active.length === 0 ? (
          <div className="flex flex-col items-start gap-3 rounded-[26px] bg-white p-5">
            <p className="text-base text-ink">No bills yet. Add the ones you pay every month.</p>
            <button type="button" onClick={() => setAdding({})} className={TILE_PILL_CLASS}>
              <PlusIcon />
              Add a bill
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {groups.map((section) => (
              <GroupSection
                key={section.categoryId}
                title={section.label}
                bills={section.items}
                today={today}
                accountNames={accountNames}
                onEdit={setEditing}
                onAdd={section.categoryId === '' ? null : () => setAdding({ categoryId: section.categoryId })}
              />
            ))}
          </div>
        )}
      </section>

      {archived.length > 0 && (
        <ArchivedGroup count={archived.length} listClassName="rounded-[26px] bg-white p-3 lg:px-5">
          {archived.map((bill) => (
            <BillRow
              key={bill.id}
              bill={bill}
              today={today}
              account={accountNames.get(bill.accountId ?? '')}
              onEdit={setEditing}
            />
          ))}
        </ArchivedGroup>
      )}

      <BillSheet open={adding !== null} bill={null} categoryId={adding?.categoryId} onClose={() => setAdding(null)} />
      <BillSheet open={editing !== null} bill={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function Stat({ label, children, detail }: { label: string; children: ReactNode; detail?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-[26px] bg-white p-3.5">
      <p className="text-xs font-semibold text-ink/72">{label}</p>
      <div className="num mt-1 text-[26px] leading-tight font-extrabold [overflow-wrap:anywhere] text-ink">
        {children}
      </div>
      {detail && <p className="mt-0.5 text-sm text-ink/72">{detail}</p>}
    </div>
  );
}

type SummaryProps = { bills: BillView[]; today: string; paidIds: Set<string>; currency: DisplayCurrency };

/**
 * What the bills that are on add up to a month, how many are on, and which falls due next. Bills in more than one
 * currency, or in another than the display currency, add up to one total in the display currency at today's rate,
 * with each currency's own figure under it; without exchange rates the figures stand alone.
 */
function Summary({ bills, today, paidIds, currency }: SummaryProps) {
  const totals = monthlyTotals(bills);
  const total = monthlyDisplayTotal(bills);
  const converted = total !== null && (totals.length > 1 || monthlyFixed(bills)[0].currency !== currency);
  const off = bills.filter((bill) => !bill.on).length;
  const next = nextDue(bills, today, paidIds);
  return (
    <section aria-label="Summary" className="grid gap-3 sm:grid-cols-3">
      <Stat
        label="Every month"
        detail={
          totals.length === 0 ? (
            'No fixed amounts yet'
          ) : converted ? (
            <span className="num">{totals.join(' + ')}</span>
          ) : undefined
        }
      >
        {totals.length === 0 ? (
          'None'
        ) : converted ? (
          formatMoney(total, currency)
        ) : (
          <ul>
            {totals.map((figure) => (
              <li key={figure}>{figure}</li>
            ))}
          </ul>
        )}
      </Stat>
      <Stat label="Active bills" detail={off === 0 ? 'All on' : `${off} off`}>
        <span className="num-public">{bills.length - off}</span>
      </Stat>
      <Stat label="Due next" detail={next ? next.bill.name : 'Nothing is due'}>
        <span className="num-public">{next ? formatDay(next.date) : 'None'}</span>
      </Stat>
    </section>
  );
}

type GroupSectionProps = {
  title: string;
  bills: BillView[];
  today: string;
  accountNames: Map<string, string>;
  onEdit: (bill: BillView) => void;
  /** Adds a bill straight into this category; null for Other. */
  onAdd: (() => void) | null;
};

/** One category's bills in a white section, with what they cost a month and a way to add one more. */
function GroupSection({ title, bills, today, accountNames, onEdit, onAdd }: GroupSectionProps) {
  const headingId = useId();
  const totals = monthlyTotals(bills);
  return (
    <section aria-labelledby={headingId} className="rounded-[26px] bg-white p-5">
      <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 ${DESKTOP_COLUMNS}`}>
        <div className="min-w-0 lg:col-span-2">
          <h2 id={headingId} className="text-lg leading-tight font-extrabold [overflow-wrap:anywhere] text-ink">
            {title}
          </h2>
          <p className="mt-0.5 text-sm text-ink/72">
            <span className="num num-public">{bills.length}</span> {bills.length === 1 ? 'bill' : 'bills'}
          </p>
        </div>
        {totals.length > 0 && (
          <>
            <div className="text-right lg:col-start-3">
              {totals.map((total) => (
                <p key={total} className="num text-lg leading-tight font-extrabold text-ink">
                  {total}
                </p>
              ))}
              <p className="text-xs font-semibold text-ink/72 lg:hidden">a month</p>
            </div>
            <p className="hidden pt-0.5 text-sm text-ink/72 lg:block">a month</p>
          </>
        )}
      </div>
      <ul aria-labelledby={headingId} className="-mx-2 mt-2 lg:-mx-3">
        {bills.map((bill) => (
          <BillRow
            key={bill.id}
            bill={bill}
            today={today}
            account={accountNames.get(bill.accountId ?? '')}
            onEdit={onEdit}
          />
        ))}
      </ul>
      {onAdd && (
        <button
          type="button"
          onClick={onAdd}
          aria-label={`Add a bill to ${title}`}
          className={`mt-3 ${TILE_PILL_CLASS}`}
        >
          <PlusIcon />
          Add a bill
        </button>
      )}
    </section>
  );
}

/**
 * One bill. The whole row opens it (its name is a stretched link), and the switch and the icon buttons sit above that
 * link. On a desktop the cells line up in columns; on a phone the name, its schedule and account and a pill are on the
 * left, the amount and the controls on the right.
 */
function BillRow({
  bill,
  today,
  account,
  onEdit,
}: {
  bill: BillView;
  today: string;
  account: string | undefined;
  onEdit: (bill: BillView) => void;
}) {
  const patch = usePatchBill();
  const toast = useToast();
  const tag = bill.archived ? null : bill.on ? startsLabel(bill.activeFrom, today) : 'Off';
  const dim = bill.on || bill.archived ? '' : 'opacity-60';
  const pill = tag && <span className="rounded-full bg-mist px-2.5 py-0.5 text-xs font-semibold text-ink">{tag}</span>;

  function switchTo(on: boolean) {
    patch.mutate(
      { id: bill.id, patch: { on } },
      {
        onSuccess: (view) => toast(on ? withStart('Bill switched on', view.activeFrom, today) : 'Bill switched off'),
        onError: (error) => toast(failure(error, 'Couldn’t switch the bill. Try again.'), 'error'),
      },
    );
  }

  function archive(archived: boolean) {
    patch.mutate(
      { id: bill.id, patch: { archived } },
      {
        onSuccess: (view) => toast(archived ? 'Bill archived' : withStart('Bill restored', view.activeFrom, today)),
        onError: (error) =>
          toast(failure(error, `Couldn’t ${archived ? 'archive' : 'restore'} the bill. Try again.`), 'error'),
      },
    );
  }

  return (
    <li
      aria-label={bill.name}
      className={`card-link relative grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl px-2 py-1.5 before:absolute before:inset-x-3 before:top-0 before:h-px before:bg-ink/10 first:before:hidden lg:px-3 ${DESKTOP_COLUMNS}`}
    >
      <div className={`row-span-2 min-w-0 py-1 lg:row-span-1 ${dim}`}>
        <Link
          to={pathOf(bill)}
          className="card-link-target block text-base font-semibold [overflow-wrap:anywhere] text-ink outline-offset-4 after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-2 focus-visible:outline-teal"
        >
          {bill.name}
        </Link>
        <p className="text-sm text-ink/72 lg:hidden">
          {[scheduleLabel(bill.schedule), account].filter(Boolean).join(' · ')}
        </p>
        {account && <p className="hidden text-sm text-ink/72 lg:block">{account}</p>}
        {pill && <p className="mt-1 lg:hidden">{pill}</p>}
      </div>
      <p className={`hidden text-sm text-ink lg:block ${dim}`}>{scheduleLabel(bill.schedule)}</p>
      <p className={`num text-right text-base font-semibold text-ink ${dim}`}>
        {formatBillAmount(bill.amountMinor, bill.currency)}
      </p>
      <div className={`hidden lg:block ${dim}`}>{pill}</div>
      <div className="flex items-center justify-end lg:contents">
        {!bill.archived && (
          <label className="group grid size-11 shrink-0 cursor-pointer place-items-center lg:col-start-5">
            <input
              type="checkbox"
              role="switch"
              checked={bill.on}
              disabled={patch.isPending}
              onChange={(event) => switchTo(event.target.checked)}
              aria-label={`${bill.name} fills monthly bills`}
              className="sr-only"
            />
            <span
              aria-hidden="true"
              className="relative h-6 w-10 rounded-full border border-teal/55 bg-white transition-colors group-has-[:checked]:border-teal group-has-[:checked]:bg-teal group-has-[:disabled]:opacity-60 group-has-[:focus-visible]:outline-2 group-has-[:focus-visible]:outline-offset-2 group-has-[:focus-visible]:outline-teal"
            >
              <span className="absolute top-0.5 left-0.5 size-4 rounded-full bg-teal transition-transform group-has-[:checked]:translate-x-4 group-has-[:checked]:bg-white" />
            </span>
          </label>
        )}
        <div className="flex justify-end lg:col-start-6">
          {bill.archived ? (
            <CardIconButton label={`Restore ${bill.name}`} disabled={patch.isPending} onClick={() => archive(false)}>
              <RestoreIcon />
            </CardIconButton>
          ) : (
            <>
              <CardIconButton label={`Edit ${bill.name}`} onClick={() => onEdit(bill)}>
                <PencilIcon />
              </CardIconButton>
              <CardIconButton label={`Archive ${bill.name}`} disabled={patch.isPending} onClick={() => archive(true)}>
                <ArchiveIcon />
              </CardIconButton>
            </>
          )}
        </div>
      </div>
    </li>
  );
}
