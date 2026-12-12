import { formatMoney, roundHalfAwayFromZero, type AnalyticsView } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { nothingSpent } from './text';

/** A segment narrower than this, in percent, has no room for its label; the chart's description and the amounts below say it. */
const MIN_LABELLED_SHARE = 8;

/** What the month's bills cost against everything else, as one bar of two shares that add up to 100. */
export function BillsSplit({ data }: { data: AnalyticsView }) {
  const { month, currency, state, bills } = data;
  const total = bills.billsMinor + bills.otherMinor;
  const billsShare = total === 0 ? 0 : roundHalfAwayFromZero((bills.billsMinor * 100) / total);
  const segments = [
    { id: 'bills', share: billsShare, style: 'bg-ink text-white' },
    { id: 'other', share: 100 - billsShare, style: 'bg-white/65 text-ink' },
  ].filter((segment) => segment.share > 0);

  return (
    <TileFrame title="Bills against everyday spending" titleStyle="heading" tone="blush">
      {total === 0 ? (
        <p className="mt-2 text-sm">{nothingSpent(month, state)}</p>
      ) : (
        <>
          <div
            role="img"
            aria-label={`Monthly bills ${billsShare}%, everything else ${100 - billsShare}%`}
            className="mt-3 flex h-[26px] overflow-hidden rounded-[10px]"
          >
            {segments.map(({ id, share, style }) => (
              <span
                key={id}
                data-segment={id}
                className={`num grid place-items-center overflow-hidden text-[11px] font-semibold ${style}`}
                style={{ width: `${share}%` }}
              >
                {share >= MIN_LABELLED_SHARE && `${share}%`}
              </span>
            ))}
          </div>
          <p className="mt-2 flex flex-wrap justify-between gap-x-3 text-xs">
            <span>
              Monthly bills <span className="num font-semibold">{formatMoney(bills.billsMinor, currency)}</span>
            </span>
            <span>
              Everything else <span className="num font-semibold">{formatMoney(bills.otherMinor, currency)}</span>
            </span>
          </p>
        </>
      )}
    </TileFrame>
  );
}
