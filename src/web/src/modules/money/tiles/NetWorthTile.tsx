import { formatMoney, MONEY_TILES, type NetWorthTile } from '@magnetary/shared';
import { RollingNumber } from '../../../components/RollingNumber';
import { TileFrame } from '../../../components/Tile';
import { formatSignedMoney, formatSignedPercent } from '../../../lib/format';
import { textOf, useT } from '../../../lib/i18n';
import { defineTile, type TileProps } from '../../types';
import { labels } from '../labels';
import { messages } from './messages';

/** The total steps down a size past this many characters, so `1,234,567.89 ₼` still fits a 390 px phone. */
const LONG_TOTAL = 11;

const LINE_WIDTH = 300;
const LINE_HEIGHT = 48;
/** Keeps the stroke inside the drawing at the top and the bottom. */
const LINE_PAD = 3;

/** The points of the line: spaced by date, the highest total at the top. A flat line runs through the middle. */
function linePoints(line: NetWorthTile['line']): string {
  const first = Date.parse(line[0]!.date);
  const span = Date.parse(line[line.length - 1]!.date) - first;
  const totals = line.map((point) => point.totalMinor);
  const low = Math.min(...totals);
  const high = Math.max(...totals);
  return line
    .map((point) => {
      const x = span > 0 ? ((Date.parse(point.date) - first) / span) * LINE_WIDTH : 0;
      const y =
        high > low
          ? LINE_HEIGHT - LINE_PAD - ((point.totalMinor - low) / (high - low)) * (LINE_HEIGHT - 2 * LINE_PAD)
          : LINE_HEIGHT / 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function NetWorthTileView({ data, currency }: TileProps<NetWorthTile>) {
  const t = useT(messages);
  const change = data.changeMonthMinor;
  const big = formatMoney(data.totalMinor, currency).length <= LONG_TOTAL;
  const { line } = data;

  return (
    <TileFrame title={t.netWorth} to="/accounts" tone="teal" className="rounded-[30px]! px-[18px]! py-4!">
      <RollingNumber
        minor={data.totalMinor}
        currency={currency}
        className={`mt-1 block leading-none font-extrabold tracking-[-0.03em] ${big ? 'text-[44px]' : 'text-[34px]'}`}
      />
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-white/75">
        {change !== null && (
          <span
            className={`num rounded-full px-2.5 py-1 font-bold ${change < 0 ? 'bg-blush text-ink' : 'bg-mint text-teal'}`}
          >
            {t.thisMonth(
              data.changeMonthPct === null
                ? formatSignedMoney(change, currency)
                : formatSignedPercent(data.changeMonthPct),
            )}
          </span>
        )}
        <span>
          {t.banks} <RollingNumber minor={data.banksMinor} currency={currency} className="font-semibold text-white" />
        </span>
        <span>
          {t.crypto} <RollingNumber minor={data.cryptoMinor} currency={currency} className="font-semibold text-white" />
        </span>
      </div>
      {line.length >= 2 && (
        <svg
          role="img"
          aria-label={t.line(
            formatMoney(line[0]!.totalMinor, currency),
            formatMoney(line[line.length - 1]!.totalMinor, currency),
          )}
          viewBox={`0 0 ${LINE_WIDTH} ${LINE_HEIGHT}`}
          preserveAspectRatio="none"
          fill="none"
          className="mt-3 h-12 w-full stroke-mint"
        >
          <polyline
            points={linePoints(line)}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
    </TileFrame>
  );
}

export const netWorthTile = defineTile<NetWorthTile>({
  id: MONEY_TILES.netWorth,
  get title() {
    return textOf(labels.netWorth);
  },
  order: 20,
  size: 'hero',
  Component: NetWorthTileView,
});
