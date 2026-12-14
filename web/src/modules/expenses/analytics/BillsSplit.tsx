import { formatMoney, roundHalfAwayFromZero, type AnalyticsView } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { formatMonthName } from '../../../lib/format';
import { NEW_TAB, spendingHref } from '../spendingLinks';
import { nothingSpent } from './text';

/** A segment narrower than this, in percent, has no room for its label; the chart's description and the amounts below say it. */
const MIN_LABELLED_SHARE = 8;

/** What the month's bills cost against everything else, as one bar of two shares that add up to 100. */
export function BillsSplit({ data }: { data: AnalyticsView }) {
  const { month, currency, state, bills } = data;
  const total = bills.billsMinor + bills.otherMinor;
  const billsShare = total === 0 ? 0 : roundHalfAwayFromZero((bills.billsMinor * 100) / total);
  const segments = [
    { id: 'bills', share: billsShare, style: 'bg-ink text-white', name: 'monthly bills' },
    { id: 'other', share: 100 - billsShare, style: 'bg-white/65 text-ink', name: 'everyday spending' },
  ].filter((segment) => segment.share > 0);
  // Each part opens the month's expenses of that kind in a new tab.
  const hrefs = {
    bills: spendingHref({ month, type: 'bill' }),
    other: spendingHref({ month, type: 'everyday' }),
  };
  const opens = (name: string) => `Open ${name} in ${formatMonthName(month)} in a new tab`;
  const focus = 'outline-offset-2 focus-visible:outline-2 focus-visible:outline-ink';

  return (
    <TileFrame title="Bills against everyday spending" titleStyle="heading" tone="blush">
      {total === 0 ? (
        <p className="mt-2 text-sm">{nothingSpent(month, state)}</p>
      ) : (
        <>
          <div
            role="group"
            aria-label={`Monthly bills ${billsShare}%, everything else ${100 - billsShare}%`}
            className="mt-3 flex h-[26px] overflow-hidden rounded-[10px]"
          >
            {segments.map(({ id, share, style, name }) => (
              <a
                key={id}
                href={hrefs[id as 'bills' | 'other']}
                {...NEW_TAB}
                aria-label={`${name}, ${share}%. ${opens(name)}`}
                data-segment={id}
                className={`num grid place-items-center overflow-hidden text-[11px] font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal ${style}`}
                style={{ width: `${share}%` }}
              >
                {share >= MIN_LABELLED_SHARE && `${share}%`}
              </a>
            ))}
          </div>
          <p className="mt-1 flex flex-wrap justify-between gap-x-3 text-xs">
            <a
              href={hrefs.bills}
              {...NEW_TAB}
              aria-label={`${opens('monthly bills')}, ${formatMoney(bills.billsMinor, currency)}`}
              className={`rounded-lg py-2.5 underline decoration-ink/30 underline-offset-2 hover:decoration-ink ${focus}`}
            >
              Monthly bills <span className="num font-semibold">{formatMoney(bills.billsMinor, currency)}</span>
            </a>
            <a
              href={hrefs.other}
              {...NEW_TAB}
              aria-label={`${opens('everyday spending')}, ${formatMoney(bills.otherMinor, currency)}`}
              className={`rounded-lg py-2.5 underline decoration-ink/30 underline-offset-2 hover:decoration-ink ${focus}`}
            >
              Everything else <span className="num font-semibold">{formatMoney(bills.otherMinor, currency)}</span>
            </a>
          </p>
        </>
      )}
    </TileFrame>
  );
}
