import type { DisplayCurrency, TradingSummary } from '@magnetary/shared';
import { TileFrame } from '../../components/Tile';
import { formatSignedMoney } from '../../lib/format';
import { useT } from '../../lib/i18n';
import { amountTone, share } from './format';
import { messages } from './messages';

const FIGURE = 'num mt-1 truncate text-[26px] leading-tight font-extrabold';

type FiguresProps = {
  summary: TradingSummary;
  currency: DisplayCurrency;
  /** Under the profit, such as the period before. */
  line?: string;
};

/** A period in four tiles: the profit, the win rate, the profit factor and the average win and loss. */
export function Figures({ summary, currency, line = '\u00a0' }: FiguresProps) {
  const t = useT(messages);
  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      <TileFrame title={t.netProfit}>
        <p className={`${FIGURE} ${amountTone(summary.netMinor)}`}>{formatSignedMoney(summary.netMinor, currency)}</p>
        <p className="num text-sm text-ink/72">{line}</p>
      </TileFrame>
      <TileFrame title={t.winRate}>
        <p className={`${FIGURE} num-public`}>{share(summary.winRate)}</p>
        <p className="num num-public text-sm text-ink/72">{t.wonLost(summary.wins, summary.losses)}</p>
      </TileFrame>
      <TileFrame title={t.profitFactor}>
        <p className={`${FIGURE} num-public`}>
          {summary.profitFactor === null ? '–' : summary.profitFactor.toFixed(2)}
        </p>
        <p className="text-sm text-ink/72">{summary.profitFactor === null ? t.noLosses : t.profitFactorLine}</p>
      </TileFrame>
      <TileFrame title={t.averageWin}>
        <p className={FIGURE}>
          {summary.averageWinMinor === null ? '–' : formatSignedMoney(summary.averageWinMinor, currency)}
        </p>
        <p className="num text-sm text-ink/72">
          {summary.averageLossMinor === null
            ? t.noLosses
            : t.averageLoss(formatSignedMoney(summary.averageLossMinor, currency))}
        </p>
      </TileFrame>
    </div>
  );
}
