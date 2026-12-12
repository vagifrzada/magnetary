import { formatMoney, type BillView } from '@board/shared';
import { useState } from 'react';
import { SECONDARY_BUTTON_CLASS } from '../../components/formControls';
import { LoadError, SkeletonRows } from '../../components/parts';
import { TileFrame } from '../../components/Tile';
import { useAllCategories } from '../money/public';
import { BillSheet } from './BillSheet';
import { useBills } from './hooks';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 1st, 2nd, 3rd, 4th, 11th, 21st. */
function ordinal(n: number): string {
  const teens = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teens ? 'th' : (({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th');
  return `${n}${suffix}`;
}

/** 'Monthly on the 1st' or 'Yearly on Mar 15'. */
function scheduleOf({ schedule }: BillView): string {
  return schedule.kind === 'yearly'
    ? `Yearly on ${MONTHS[schedule.month - 1]} ${schedule.day}`
    : `Monthly on the ${ordinal(schedule.day)}`;
}

/** The recurring bills the checklist is built from: those that are on first, those that are off dimmed. */
export function BillsList() {
  const bills = useBills();
  // The sheet needs the categories, so they load with the list and the form is there as soon as it opens.
  useAllCategories();
  const [editing, setEditing] = useState<BillView | null>(null);
  const [open, setOpen] = useState(false);

  // Bills that are on first, each group in the order the server gave.
  const sorted = bills.data && [...bills.data.filter((bill) => bill.on), ...bills.data.filter((bill) => !bill.on)];

  function openSheet(bill: BillView | null) {
    setEditing(bill);
    setOpen(true);
  }

  return (
    <TileFrame title="Bills" tone="white" busy={bills.isPending}>
      <div className="-mx-2 mt-1">
        {sorted === undefined ? (
          bills.isError ? (
            <LoadError
              message="Couldn’t load your bills."
              onRetry={() => void bills.refetch()}
              retrying={bills.isFetching}
            />
          ) : (
            <SkeletonRows count={3} />
          )
        ) : (
          <>
            <div className="px-2 py-2">
              <button
                type="button"
                onClick={() => openSheet(null)}
                className={SECONDARY_BUTTON_CLASS}
              >
                New bill
              </button>
            </div>
            {sorted.length === 0 ? (
              <p className="px-2 py-3 text-base text-ink/72">
                No bills yet. Add the ones you pay every month.
              </p>
            ) : (
              <ul aria-label="Bills">
                {sorted.map((bill) => (
                  <li
                    key={bill.id}
                    aria-label={bill.name}
                    className="border-b border-ink/10 last:border-b-0"
                  >
                    <button
                      type="button"
                      aria-label={`Edit ${bill.name}`}
                      onClick={() => openSheet(bill)}
                      className="flex min-h-14 w-full items-center justify-between gap-4 px-2 py-2 text-left outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/5"
                    >
                      <span className="min-w-0">
                        <span
                          className={`block truncate text-base ${bill.on ? 'text-ink' : 'text-ink/72'}`}
                        >
                          {bill.name}
                        </span>
                        <span className="block text-sm text-ink/72">{scheduleOf(bill)}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span
                          className={`num block text-base ${bill.on ? 'text-ink' : 'text-ink/72'}`}
                        >
                          {formatMoney(bill.amountMinor, bill.currency)}
                        </span>
                        {!bill.on && <span className="block text-sm text-ink/72">Off</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      <BillSheet open={open} bill={editing} onClose={() => setOpen(false)} />
    </TileFrame>
  );
}
