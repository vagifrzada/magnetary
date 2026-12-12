import { EXPENSES_TILES, formatMoney, lastDayOfMonth, sameDayLastMonth, type PaceTile } from '@board/shared';
import { RollingNumber } from '../../../components/RollingNumber';
import { TileFrame } from '../../../components/Tile';
import { formatDay } from '../../../lib/format';
import { defineTile, type TileProps } from '../../types';
import { PaceLines } from '../analytics/PaceLines';

/** The figure steps down a size past this many characters, so `$12,345.67` still fits the half-width tile. */
const LONG_FIGURE = 9;

function PaceTileView({ data, currency, today }: TileProps<PaceTile>) {
  const lastDay = formatDay(`${data.month}-${lastDayOfMonth(data.month)}`);
  // Last month's total on today's day of the month, or on its last day when it was shorter.
  const lastMonthByNow = data.lastMonth[Math.min(Number(today.slice(8)), data.lastMonth.length) - 1] ?? 0;

  return (
    <TileFrame title="Spending pace" to="/expenses?tab=analytics" tone="white">
      <RollingNumber
        minor={data.spentMinor}
        currency={currency}
        className={`mt-1 block leading-none font-extrabold tracking-[-0.02em] ${
          formatMoney(data.spentMinor, currency).length <= LONG_FIGURE ? 'text-[26px]' : 'text-[22px]'
        }`}
      />
      <p className="mt-2 text-sm">
        About <span className="num">{formatMoney(data.projectedMinor, currency)}</span> by {lastDay}
      </p>
      <PaceLines
        thisMonth={data.thisMonth}
        lastMonth={data.lastMonth}
        daysInMonth={lastDayOfMonth(data.month)}
        projectedMinor={null}
        tone="light"
      />
      <p className="sr-only">{`By ${formatDay(sameDayLastMonth(today))} last month: ${formatMoney(lastMonthByNow, currency)}.`}</p>
    </TileFrame>
  );
}

export const paceTile = defineTile<PaceTile>({
  id: EXPENSES_TILES.pace,
  title: 'Spending pace',
  order: 60,
  size: 'half',
  Component: PaceTileView,
});
