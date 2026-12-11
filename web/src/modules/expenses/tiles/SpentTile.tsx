import { EXPENSES_TILES, type SpentTile } from '@board/shared';
import { Link } from 'react-router';
import { LimitBar } from '../../../components/LimitBar';
import { RollingNumber } from '../../../components/RollingNumber';
import { TileFrame } from '../../../components/Tile';
import { formatDay, formatMonthName, formatSpentOfLimit } from '../../../lib/format';
import { defineTile, type TileProps } from '../../types';

/** How this month compares with last month by the same day: a rounded percent, or the same when it rounds to none. */
function comparison(data: SpentTile): string | null {
  if (data.lastMonthToDateMinor === 0) return null;
  const by = formatDay(data.comparedTo);
  const percent = Math.round((Math.abs(data.totalMinor - data.lastMonthToDateMinor) * 100) / data.lastMonthToDateMinor);
  if (percent === 0) return `The same as by ${by}`;
  return `${percent}% ${data.totalMinor < data.lastMonthToDateMinor ? 'less' : 'more'} than by ${by}`;
}

/*
 * The spent and limit amounts are written out beside each bar, so the state never rests on colour alone. The bar
 * carries the same words for a screen reader, so the visible line is hidden from it.
 */
function LimitRows({ limits }: { limits: SpentTile['limits'] }) {
  return (
    <ul className="mt-4 flex flex-col gap-3">
      {limits.map((limit) => {
        const amounts = formatSpentOfLimit(limit.spentMinor, limit.limitMinor, limit.currency);
        return (
          <li key={limit.categoryId}>
            <div aria-hidden="true" className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">{limit.name}</span>
              <span className={`num shrink-0 ${limit.state === 'over' ? 'font-bold text-pomegranate' : ''}`}>
                {amounts}
              </span>
            </div>
            <LimitBar spentMinor={limit.spentMinor} limitMinor={limit.limitMinor} label={`${limit.name} ${amounts}`} />
          </li>
        );
      })}
    </ul>
  );
}

function SpentTileView({ data, currency }: TileProps<SpentTile>) {
  const compared = comparison(data);

  return (
    <TileFrame title={`Spent in ${formatMonthName(data.month)}`} to="/expenses?tab=analytics" tone="mint">
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <RollingNumber
          minor={data.totalMinor}
          currency={currency}
          className="text-[26px] leading-none font-extrabold tracking-[-0.02em]"
        />
        {compared !== null && (
          <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold text-ink">{compared}</span>
        )}
      </div>
      {data.limits.length === 0 ? (
        <p className="mt-3 text-sm">
          No limits set. Add one in{' '}
          <Link
            to="/settings"
            // 44 px tall as a thumb needs, with the extra height folded into the line by the negative margin.
            className="relative z-10 -my-3 inline-flex min-h-11 items-center font-semibold underline outline-offset-2 focus-visible:outline-2 focus-visible:outline-current"
          >
            Settings
          </Link>
          .
        </p>
      ) : (
        <LimitRows limits={data.limits} />
      )}
    </TileFrame>
  );
}

export const spentTile = defineTile<SpentTile>({
  id: EXPENSES_TILES.spent,
  title: 'Spent this month',
  order: 70,
  size: 'wide',
  Component: SpentTileView,
});
