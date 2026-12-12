import { EXPENSES_TILES, formatMoney, lastDayOfMonth, sameDayLastMonth, type PaceTile } from '@board/shared';
import { RollingNumber } from '../../../components/RollingNumber';
import { TileFrame } from '../../../components/Tile';
import { formatDay } from '../../../lib/format';
import { defineTile, type TileProps } from '../../types';

/** The figure steps down a size past this many characters, so `$12,345.67` still fits the half-width tile. */
const LONG_FIGURE = 9;

const LINE_WIDTH = 300;
const LINE_HEIGHT = 48;
/** Keeps the stroke inside the drawing at the top and the bottom. */
const LINE_PAD = 3;

/** The points of a running total: day 1 at the left edge, the last day of the longer month at the right, `high` at the top. */
function linePoints(totals: number[], days: number, high: number): string {
  return totals
    .map((minor, i) => {
      const x = days > 1 ? (i / (days - 1)) * LINE_WIDTH : 0;
      const y = LINE_HEIGHT - LINE_PAD - (high > 0 ? (minor / high) * (LINE_HEIGHT - 2 * LINE_PAD) : 0);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function PaceTileView({ data, currency, today }: TileProps<PaceTile>) {
  const lastDay = formatDay(`${data.month}-${lastDayOfMonth(data.month)}`);
  const days = Math.max(lastDayOfMonth(data.month), data.lastMonth.length);
  const high = Math.max(0, ...data.thisMonth, ...data.lastMonth);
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
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${LINE_WIDTH} ${LINE_HEIGHT}`}
        preserveAspectRatio="none"
        fill="none"
        className="mt-3 h-12 w-full"
      >
        <polyline
          points={linePoints(data.lastMonth, days, high)}
          className="stroke-ink/30"
          strokeWidth="2"
          strokeDasharray="4 4"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        <polyline
          points={linePoints(data.thisMonth, days, high)}
          className="stroke-teal"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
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
