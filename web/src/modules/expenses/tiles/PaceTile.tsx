import { EXPENSES_TILES, formatMoney, lastDayOfMonth, sameDayLastMonth, type PaceTile } from '@magnetary/shared';
import { RollingNumber } from '../../../components/RollingNumber';
import { TileFrame } from '../../../components/Tile';
import { formatDay } from '../../../lib/format';
import { tr, useT } from '../../../lib/i18n';
import { halfTileFigureSize } from '../../../lib/figureSize';
import { defineTile, type TileProps } from '../../types';
import { PaceLines } from '../analytics/PaceLines';
import { messages } from './messages';

function PaceTileView({ data, currency, today }: TileProps<PaceTile>) {
  const t = useT(messages);
  const lastDay = formatDay(`${data.month}-${lastDayOfMonth(data.month)}`);
  // Last month's total on today's day of the month, or on its last day when it was shorter.
  const lastMonthByNow = data.lastMonth[Math.min(Number(today.slice(8)), data.lastMonth.length) - 1] ?? 0;

  return (
    <TileFrame title={t.spendingPace} to="/expenses/analytics" tone="white">
      <RollingNumber
        minor={data.spentMinor}
        currency={currency}
        className={`mt-1 block leading-none font-extrabold tracking-[-0.02em] ${halfTileFigureSize(formatMoney(data.spentMinor, currency))}`}
      />
      <p className="mt-2 text-sm">
        {t.about(<span className="num">{formatMoney(data.projectedMinor, currency)}</span>, lastDay)}
      </p>
      <PaceLines
        thisMonth={data.thisMonth}
        lastMonth={data.lastMonth}
        daysInMonth={lastDayOfMonth(data.month)}
        projectedMinor={null}
        tone="light"
      />
      <p className="sr-only">
        {t.lastMonthByNow(formatDay(sameDayLastMonth(today)), formatMoney(lastMonthByNow, currency))}
      </p>
    </TileFrame>
  );
}

export const paceTile = defineTile<PaceTile>({
  id: EXPENSES_TILES.pace,
  get title() {
    return tr(messages).spendingPace;
  },
  order: 60,
  size: 'half',
  Component: PaceTileView,
});
