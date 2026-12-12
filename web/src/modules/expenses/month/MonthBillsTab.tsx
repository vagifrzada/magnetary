import type { MonthBillView, PeriodState } from '@magnetary/shared';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { NoteEditor } from '../../../components/NoteEditor';
import { PAGE_ACTION_CLASS } from '../../../components/formControls';
import { LoadError, SkeletonRows } from '../../../components/parts';
import { TileFrame } from '../../../components/Tile';
import { formatMonthName } from '../../../lib/format';
import { useAllAccounts } from '../../money/public';
import { useMonth, useSaveMonthNote } from '../hooks';
import { PayBillSheet } from '../PayBillSheet';
import { MonthBillRow } from './MonthBillRow';
import { OneOffBillSheet } from './OneOffBillSheet';

type MonthBillsTabProps = {
  month: string;
  state: PeriodState;
  today: string;
};

/** One month's bills to tick off: stored for this month and the past, previewed for a future one, plus its note. */
export function MonthBillsTab({ month, state, today }: MonthBillsTabProps) {
  const view = useMonth(month);
  const accounts = useAllAccounts();
  const [paying, setPaying] = useState<MonthBillView | null>(null);
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const bills = view.data?.bills;
  const monthName = formatMonthName(month);
  const accountNames = new Map(accounts.data?.map((account) => [account.id, account.name]));
  const paidCount = bills?.filter((bill) => bill.paid !== null).length ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <TileFrame
        title={`${monthName} bills`}
        titleStyle="heading"
        tone="blush"
        className="!p-5"
        aside={bills && bills.length > 0 ? `${paidCount} of ${bills.length} paid` : undefined}
        busy={view.isPending}
      >
        {bills?.some((bill) => bill.preview) && (
          <p className="pt-3 text-sm text-ink/72">Preview: these bills join {monthName} when it starts.</p>
        )}
        {/* Rows sit 8 px in from their own edge, so the list steps out to line them up with the title. */}
        <div className="-mx-2 mt-1">
          {bills ? (
            bills.length === 0 ? (
              <p className="px-2 py-3 text-sm">
                {state === 'past'
                  ? `No bills were listed for ${monthName}.`
                  : `No bills due in ${monthName}. Add one for this month, or set up the ones you pay every month in All bills.`}
              </p>
            ) : (
              <ul>
                {bills.map((bill) => (
                  // Preview ids repeat from month to month, so a row's own state never moves to another month.
                  <li key={`${month}:${bill.id}`}>
                    <MonthBillRow
                      bill={bill}
                      month={month}
                      today={today}
                      paidFrom={bill.paid ? accountNames.get(bill.paid.accountId) : undefined}
                      onPay={setPaying}
                      addButton={addButton}
                    />
                  </li>
                ))}
              </ul>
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
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <button ref={addButton} type="button" onClick={() => setAdding(true)} className={PAGE_ACTION_CLASS}>
            <span aria-hidden="true" className="text-lg leading-none">
              +
            </span>
            Add a bill for {monthName}
          </button>
          <Link to="/expenses/bills" className={PAGE_ACTION_CLASS}>
            All bills
          </Link>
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
