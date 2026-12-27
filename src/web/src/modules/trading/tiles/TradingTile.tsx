import { formatMoney, isoWeekday, lastDayOfMonth, TRADING_TILES, type TradingMonthTile } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { halfTileFigureSize } from '../../../lib/figureSize';
import { formatMonthName, formatSignedMoney } from '../../../lib/format';
import { textOf, useT } from '../../../lib/i18n';
import { defineTile, type TileProps } from '../../types';
import { amountTone, share } from '../format';
import { messages } from '../messages';

/** The month so far, today and the balance, beside the month's days as green and red squares. */
function TradingTileView({ data, currency, today }: TileProps<TradingMonthTile>) {
  const t = useT(messages);
  const { month, netMinor, todayMinor, targetMinor, balanceMinor } = data;
  const net = formatSignedMoney(netMinor, currency);

  return (
    <TileFrame title={t.title} to="/trading">
      <div className="mt-1 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm">{formatMonthName(month)}</p>
          <p
            className={`num leading-tight font-extrabold tracking-[-0.02em] ${halfTileFigureSize(net)} ${amountTone(netMinor)}`}
          >
            {net}
          </p>
          {data.days.length === 0 ? (
            <p className="mt-1 text-sm">{t.tileEmpty}</p>
          ) : (
            <>
              <p className="num mt-1 text-sm">
                {t.today}{' '}
                <span className={`font-semibold ${amountTone(todayMinor ?? 0)}`}>
                  {todayMinor === null ? t.nothingYet : formatSignedMoney(todayMinor, currency)}
                </span>
              </p>
              <p className="num num-public text-xs text-ink/72">{t.greenRed(data.greenDays, data.redDays)}</p>
            </>
          )}
          {balanceMinor !== null && (
            <p className="num mt-1 text-sm">
              {t.balance} <span className="font-semibold">{formatMoney(balanceMinor, currency)}</span>
            </p>
          )}
          {targetMinor !== null && (
            <p className="num text-xs text-ink/72">
              {t.targetLine(share(Math.max(0, netMinor / targetMinor)), formatMoney(targetMinor, currency))}
            </p>
          )}
        </div>
        <MonthSquares data={data} today={today} />
      </div>
    </TileFrame>
  );
}

function MonthSquares({ data, today }: { data: TradingMonthTile; today: string }) {
  const byDate = new Map(data.days.map((day) => [day.date, day.netMinor]));
  const fill = (date: string) => {
    const net = byDate.get(date);
    if (net === undefined || net === 0) return date > today ? 'bg-ink/4' : 'bg-track';
    return net > 0 ? 'bg-mint-deep' : 'bg-blush-deep';
  };
  return (
    <div aria-hidden="true" className="grid shrink-0 grid-cols-7 gap-1">
      {Array.from({ length: isoWeekday(`${data.month}-01`) - 1 }, (_, index) => (
        <span key={`blank-${index}`} />
      ))}
      {Array.from({ length: lastDayOfMonth(data.month) }, (_, index) => {
        const date = `${data.month}-${String(index + 1).padStart(2, '0')}`;
        return (
          <span
            key={date}
            className={`size-3.5 rounded-[4px] ${fill(date)} ${date === today ? 'outline-2 outline-ink' : ''}`}
          />
        );
      })}
    </div>
  );
}

export const tradingTile = defineTile<TradingMonthTile>({
  id: TRADING_TILES.month,
  get title() {
    return textOf({ en: 'Trading', az: 'Treydinq' });
  },
  order: 75,
  size: 'wide',
  Component: TradingTileView,
});
