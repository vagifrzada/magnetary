import { formatMoney, type BillView } from '@board/shared';
import { useState } from 'react';
import { SECONDARY_BUTTON_CLASS } from '../../components/formControls';
import { LoadError, Section, SkeletonRows } from '../../components/parts';
import { useAllCategories } from '../money/public';
import { BillSheet } from './BillSheet';
import { useBills } from './hooks';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'Monthly, day 1' or 'Yearly, Mar 15'. */
function scheduleOf(bill: BillView): string {
  if (bill.cadence === 'yearly' && bill.dueMonth !== null) {
    return `Yearly, ${MONTHS[bill.dueMonth - 1]} ${bill.dueDay}`;
  }
  return `Monthly, day ${bill.dueDay}`;
}

/** The recurring bills the checklist is built from: active ones first, paused ones dimmed. */
export function BillsList() {
  const bills = useBills();
  // The sheet needs the categories, so they load with the list and the form is there as soon as it opens.
  useAllCategories();
  const [editing, setEditing] = useState<BillView | null>(null);
  const [open, setOpen] = useState(false);

  // Active bills first, each group in the order the server gave.
  const sorted = bills.data && [
    ...bills.data.filter((bill) => bill.active),
    ...bills.data.filter((bill) => !bill.active),
  ];

  function openSheet(bill: BillView | null) {
    setEditing(bill);
    setOpen(true);
  }

  return (
    <Section title="Bills" busy={bills.isPending}>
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
                        className={`block truncate text-base ${bill.active ? 'text-ink' : 'text-ink/72'}`}
                      >
                        {bill.name}
                      </span>
                      <span className="block text-sm text-ink/72">{scheduleOf(bill)}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span
                        className={`num block text-base ${bill.active ? 'text-ink' : 'text-ink/72'}`}
                      >
                        {formatMoney(bill.amountMinor, bill.currency)}
                      </span>
                      {!bill.active && <span className="block text-sm text-ink/72">Paused</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <BillSheet open={open} bill={editing} onClose={() => setOpen(false)} />
    </Section>
  );
}
