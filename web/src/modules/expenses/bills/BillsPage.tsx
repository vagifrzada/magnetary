import { formatMoney, type BillView } from '@magnetary/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { ArchivedGroup } from '../../../components/ArchivedGroup';
import { PRIMARY_BUTTON_CLASS, TILE_PILL_CLASS } from '../../../components/formControls';
import { BackLink, LoadError, SkeletonRows } from '../../../components/parts';
import { TileFrame } from '../../../components/Tile';
import { useToast } from '../../../components/Toast';
import { scheduleLabel, startsLabel, withStart } from '../../../lib/schedule';
import { useToday } from '../../../lib/useToday';
import { useAllCategories } from '../../money/public';
import { BillSheet } from '../BillSheet';
import { useBills, usePatchBill } from '../hooks';

const pathOf = (bill: BillView) => `/expenses/bills/${bill.id}`;

/** The recurring bills each month's list is built from: what each costs and repeats on, and whether it is on. */
export function BillsPage() {
  const bills = useBills(true);
  const today = useToday().date;
  // The sheet needs the categories, so they load with the list and the form is there as soon as it opens.
  useAllCategories();
  const [adding, setAdding] = useState(false);

  // The ones that are on come first, the off ones after, each group in the server's order.
  const unarchived = bills.data?.filter((bill) => !bill.archived);
  const active = unarchived && [...unarchived.filter((bill) => bill.on), ...unarchived.filter((bill) => !bill.on)];
  const archived = bills.data?.filter((bill) => bill.archived) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <BackLink to="/expenses">Expenses</BackLink>
      <h1 className="text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ink">Bills</h1>
      <button type="button" onClick={() => setAdding(true)} className={`self-start ${PRIMARY_BUTTON_CLASS}`}>
        Add bill
      </button>

      <TileFrame title="Your bills" hideTitle tone="blush" busy={bills.isPending}>
        <div className="-mx-2">
          {active === undefined ? (
            bills.isError ? (
              <LoadError
                message="Couldn’t load your bills."
                onRetry={() => void bills.refetch()}
                retrying={bills.isFetching}
              />
            ) : (
              <SkeletonRows count={3} />
            )
          ) : active.length === 0 ? (
            <p className="px-2 py-3 text-base text-ink">No bills yet. Add the ones you pay every month.</p>
          ) : (
            <ul>
              {active.map((bill) => {
                const tag = bill.on ? startsLabel(bill.activeFrom, today) : 'Off';
                return (
                  <li key={bill.id} aria-label={bill.name} className="border-b border-ink/10 last:border-b-0">
                    <Link
                      to={pathOf(bill)}
                      className="flex min-h-14 items-center justify-between gap-3 rounded-xl px-2 py-2 outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/5"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-base font-medium text-ink">{bill.name}</span>
                        <span className="block text-sm text-ink/72">{scheduleLabel(bill.schedule)}</span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span className="num text-base text-ink">{formatMoney(bill.amountMinor, bill.currency)}</span>
                        {tag && (
                          <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-ink">
                            {tag}
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </TileFrame>

      {archived.length > 0 && (
        <ArchivedGroup count={archived.length} listClassName="flex flex-col gap-2.5">
          {archived.map((bill) => (
            <ArchivedRow key={bill.id} bill={bill} today={today} />
          ))}
        </ArchivedGroup>
      )}

      <BillSheet open={adding} bill={null} onClose={() => setAdding(false)} />
    </div>
  );
}

function ArchivedRow({ bill, today }: { bill: BillView; today: string }) {
  const patch = usePatchBill();
  const toast = useToast();

  return (
    <li aria-label={bill.name} className="flex items-center justify-between gap-3 rounded-[26px] bg-white p-3.5">
      <Link
        to={pathOf(bill)}
        className="min-w-0 rounded-xl outline-offset-4 focus-visible:outline-2 focus-visible:outline-teal"
      >
        <span className="block truncate text-base font-medium text-ink">{bill.name}</span>
        <span className="block text-sm text-ink/72">{scheduleLabel(bill.schedule)}</span>
      </Link>
      <button
        type="button"
        aria-label={`Restore ${bill.name}`}
        disabled={patch.isPending}
        onClick={() =>
          patch.mutate(
            { id: bill.id, patch: { archived: false } },
            {
              onSuccess: (view) => toast(withStart('Bill restored', view.activeFrom, today)),
              onError: () => toast('Couldn’t restore the bill. Try again.'),
            },
          )
        }
        className={`shrink-0 ${TILE_PILL_CLASS}`}
      >
        Restore
      </button>
    </li>
  );
}
