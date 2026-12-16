import { EXPENSES_TILES, type SpentTile } from '@magnetary/shared';
import { Link } from 'react-router';
import { LimitBar } from '../../../components/LimitBar';
import { RollingNumber } from '../../../components/RollingNumber';
import { TileFrame } from '../../../components/Tile';
import { formatMonthName, formatSpentOfLimit } from '../../../lib/format';
import { tr, useT } from '../../../lib/i18n';
import { defineTile, type TileProps } from '../../types';
import { comparisonLabel } from '../analytics/text';
import { messages } from './messages';

/*
 * The spent and limit amounts are written out beside each bar, so the state never rests on color alone. The bar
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
  const t = useT(messages);
  const compared = comparisonLabel(data.totalMinor, data.lastMonthToDateMinor, data.comparedTo);

  return (
    <TileFrame title={t.spentIn(formatMonthName(data.month))} to="/expenses" tone="mint">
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
          {t.noLimits(
            <Link
              to="/settings/categories"
              // 44 px tall as a thumb needs, with the extra height folded into the line by the negative margin.
              className="relative z-10 -my-3 inline-flex min-h-11 items-center font-semibold underline outline-offset-2 focus-visible:outline-2 focus-visible:outline-current"
            >
              {t.settings}
            </Link>,
          )}
        </p>
      ) : (
        <LimitRows limits={data.limits} />
      )}
    </TileFrame>
  );
}

export const spentTile = defineTile<SpentTile>({
  id: EXPENSES_TILES.spent,
  get title() {
    return tr(messages).spentThisMonth;
  },
  order: 70,
  size: 'wide',
  Component: SpentTileView,
});
