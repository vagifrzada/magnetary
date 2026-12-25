import { baseCoin } from '@magnetary/shared';
import type { ReactNode } from 'react';
import { TileFrame } from '../../../components/Tile';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../lib/i18n';
import type { Position } from './compute';
import { figure, forExchange, percent, priceFormat, quantityDecimals, ratio, signedFigure } from './format';
import { messages } from './messages';
import type { Calculator } from './useCalculator';

const HERO_PILL =
  'inline-flex min-h-11 items-center justify-center rounded-full px-4 text-sm font-semibold whitespace-nowrap outline-offset-2 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-50';

type SizeTileProps = { calculator: Calculator; saving: boolean; onSave: () => void };

/** The answer: the order's size, with the margin and the quantity, each copied the way an exchange takes it. */
export function SizeTile({ calculator, saving, onSave }: SizeTileProps) {
  const t = useT(messages);
  const toast = useToast();
  const { inputs, calculation } = calculator;
  const { position, errors, risk, leverage } = calculation;

  async function copy(value: number, decimals?: number) {
    const text = forExchange(value, decimals);
    try {
      await navigator.clipboard.writeText(text);
      toast(t.copied(text));
    } catch {
      toast(t.copyFailed, 'error');
    }
  }

  if (position === null) {
    return (
      <TileFrame title={t.size} tone="teal" className="!h-auto">
        <p className="mt-1 text-[34px] leading-tight font-extrabold">–</p>
        <p className="text-sm text-white/75">
          {errors.risk || errors.sl ? t.fixFields : risk === null ? t.needRisk : t.needStop}
        </p>
      </TileFrame>
    );
  }

  const { margin, quantity } = position;
  const size = figure(position.size);
  return (
    <TileFrame title={t.size} tone="teal" className="!h-auto">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p aria-live="polite" className="leading-tight">
          <span className={`num font-extrabold tracking-[-0.02em] ${size.length > 12 ? 'text-[26px]' : 'text-[34px]'}`}>
            {size}
          </span>{' '}
          <span className="font-semibold text-white/75">USDT</span>
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={() => void copy(position.size)} className={`${HERO_PILL} bg-white text-teal`}>
            {t.copySize}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onSave}
            className={`${HERO_PILL} bg-white/15 text-white active:bg-white/25`}
          >
            {t.save}
          </button>
        </div>
      </div>
      <dl className="mt-2.5 grid gap-x-6 border-t border-white/20 pt-1 sm:grid-cols-2">
        <HeroFigure
          label={leverage === null ? t.margin : `${t.margin} · ${figure(leverage, 0, 2)}x`}
          value={margin === null ? null : `${figure(margin)} USDT`}
          missing={t.setLeverage}
          copyLabel={t.copyMargin}
          onCopy={() => margin !== null && void copy(margin)}
        />
        <HeroFigure
          label={t.quantity}
          value={
            quantity === null
              ? null
              : `${figure(quantity, 0, quantityDecimals(quantity))} ${baseCoin(inputs.symbol) || t.coins}`
          }
          missing={t.addEntry}
          copyLabel={t.copyQuantity}
          onCopy={() => quantity !== null && void copy(quantity, quantityDecimals(quantity))}
        />
      </dl>
    </TileFrame>
  );
}

type HeroFigureProps = {
  label: string;
  value: string | null;
  /** What to fill in to get it. */
  missing: string;
  copyLabel: string;
  onCopy: () => void;
};

function HeroFigure({ label, value, missing, copyLabel, onCopy }: HeroFigureProps) {
  return (
    <div className="flex min-h-11 min-w-0 items-center gap-2.5">
      <dt className="shrink-0 text-xs font-semibold text-white/75">{label}</dt>
      <dd className={value === null ? 'text-sm text-white/75' : 'num min-w-0 truncate font-bold'}>
        {value ?? missing}
      </dd>
      {value !== null && (
        <button
          type="button"
          aria-label={copyLabel}
          title={copyLabel}
          onClick={onCopy}
          className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-white/80 outline-offset-[-4px] hover:text-white focus-visible:outline-2 focus-visible:outline-white active:bg-white/15"
        >
          <CopyIcon />
        </button>
      )}
    </div>
  );
}

function CopyIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="size-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
    >
      <rect x="7" y="7" width="9" height="9" rx="2" />
      <path d="M13 4.5H6A1.5 1.5 0 0 0 4.5 6v7" strokeLinecap="round" />
    </svg>
  );
}

type AlertsProps = {
  calculator: Calculator;
  /** What the day's loss limit says of this trade, when it says anything. */
  dayLimit: { tone: 'danger' | 'caution'; text: string } | null;
};

/** What to change before placing the order. */
export function Alerts({ calculator, dayLimit }: AlertsProps) {
  const t = useT(messages);
  const { position, leverage, balance } = calculator.calculation;
  const alerts: { tone: 'danger' | 'caution'; text: string }[] = dayLimit === null ? [] : [dayLimit];
  if (position !== null && position.liquidation !== null) {
    const { distance, beforeStop, nearStop } = position.liquidation;
    if (beforeStop) {
      const at = figure(leverage ?? 0, 0, 2);
      const text = t.liquidatedFirst(at, percent(distance), percent(position.stop.move), position.safeLeverage);
      alerts.push({ tone: 'danger', text });
    } else if (nearStop) {
      alerts.push({ tone: 'caution', text: t.liquidatedNear(percent(distance), position.safeLeverage) });
    }
  }
  if (position?.margin && balance !== null && position.margin > balance)
    alerts.push({ tone: 'danger', text: t.marginTooBig(figure(position.margin), figure(balance)) });
  if (alerts.length === 0) return null;
  return (
    <ul aria-live="polite" className="flex flex-col gap-2">
      {alerts.map(({ tone, text }) => (
        <li
          key={text}
          className={`num rounded-2xl px-3.5 py-2 text-sm font-semibold text-ink ${tone === 'danger' ? 'bg-blush' : 'bg-butter'}`}
        >
          {text}
        </li>
      ))}
    </ul>
  );
}

/** The trade as a chart draws it (the target and the stop on their sides of the entry, to scale) and its figures. */
export function TradeTile({ calculator }: { calculator: Calculator }) {
  const t = useT(messages);
  const { inputs, calculation } = calculator;
  const { position, long, entry } = calculation;
  if (position === null) return null;
  const { stop, target, liquidation, rewardToRisk, rewardToRiskNet, safeLeverage } = position;
  const price = priceFormat(inputs, entry);
  const [toStop, toTarget] = long ? ['−', '+'] : ['+', '−'];
  const placed = (sign: string, move: number, at: number | null) =>
    at === null ? `${sign}${percent(move)}` : t.at(`${sign}${percent(move)}`, price(at));

  const gain = (
    <Zone
      key="gain"
      tone="bg-mint"
      share={target === null ? 1 : target.move / (target.move + stop.move)}
      name={t.takeProfit}
      amount={target === null ? null : `${signedFigure(target.gross)} USDT`}
      line={target === null ? t.setTarget : placed(toTarget, target.move, target.price)}
      end={long}
    />
  );
  const loss = (
    <Zone
      key="loss"
      tone="bg-blush"
      share={target === null ? 1 : stop.move / (target.move + stop.move)}
      name={t.stopLoss}
      amount={`${signedFigure(-stop.gross)} USDT`}
      line={placed(toStop, stop.move, stop.price)}
      end={!long}
    >
      {liquidation !== null && liquidation.distance < stop.move && (
        <Level at={Math.max(2, (liquidation.distance / stop.move) * 100)} fromTop={long} label={t.liquidation} />
      )}
    </Zone>
  );
  const entryLine = (
    <div key="entry" className="relative z-10 h-0.5 bg-ink">
      <span className="num num-public absolute top-1/2 left-2 -translate-y-1/2 rounded-full bg-ink px-2 text-xs/5 font-semibold text-white">
        {entry === null ? t.entryLine : t.entryAt(price(entry))}
      </span>
    </div>
  );

  return (
    <TileFrame title={t.trade} hideTitle className="grid !h-auto gap-x-5 gap-y-3 sm:grid-cols-[13rem_minmax(0,1fr)]">
      <div className="flex min-h-50 flex-col overflow-hidden rounded-2xl">
        {long ? [gain, entryLine, loss] : [loss, entryLine, gain]}
      </div>
      <dl className="grid grid-cols-2 content-between gap-x-4 gap-y-2.5">
        <Stat
          label={t.lossAtStop}
          value={signedFigure(-stop.net)}
          line={t.withFees(figure(stop.gross), figure(stop.fees))}
          tone="text-pomegranate"
        />
        <Stat
          label={t.profitAtTarget}
          value={target && signedFigure(target.net)}
          line={target === null ? t.setTarget : t.lessFees(figure(target.gross), figure(target.fees))}
          tone={target !== null && target.net < 0 ? 'text-pomegranate' : 'text-teal'}
        />
        <Stat
          label={t.rewardToRisk}
          value={rewardToRisk && ratio(rewardToRisk)}
          line={rewardToRiskNet === null ? t.setTarget : t.afterFeesRatio(ratio(rewardToRiskNet))}
          open
        />
        <LiquidationStat calculator={calculator} position={position} price={price} />
        <Stat
          label={t.safeLeverage}
          value={t.upTo(safeLeverage)}
          line={t.safeLine}
          tone={(calculation.leverage ?? 0) > safeLeverage ? 'text-pomegranate' : undefined}
          open
        />
        <Stat
          label={t.balanceUse}
          value={position.riskOfBalance && t.riskShare(percent(position.riskOfBalance))}
          line={
            position.riskOfBalance === null
              ? t.addBalance
              : position.marginOfBalance === null
                ? t.setLeverage
                : t.marginShare(percent(position.marginOfBalance, 1))
          }
          open
        />
      </dl>
    </TileFrame>
  );
}

type LiquidationStatProps = { calculator: Calculator; position: Position; price: (price: number) => string };

function LiquidationStat({ calculator, position: { liquidation }, price }: LiquidationStatProps) {
  const t = useT(messages);
  if (calculator.calculation.leverage === null)
    return <Stat label={t.liquidation} value={null} line={t.setLeverage} open />;
  if (liquidation === null)
    return <Stat label={t.liquidation} value={t.noLiquidation} line={t.noLiquidationLine} open />;
  return (
    <Stat
      label={t.liquidation}
      value={liquidation.price === null ? t.away(percent(liquidation.distance)) : price(liquidation.price)}
      line={liquidation.price === null ? t.isolated : t.fromEntry(percent(liquidation.distance))}
      tone={liquidation.beforeStop ? 'text-pomegranate' : undefined}
      open
    />
  );
}

type StatProps = {
  label: string;
  /** Null or 0 when it can't be told yet. */
  value: string | number | null;
  line: string;
  tone?: string;
  /** Not money, so privacy mode leaves it. */
  open?: boolean;
};

function Stat({ label, value, line, tone = 'text-ink', open = false }: StatProps) {
  const shown = open ? 'num num-public' : 'num';
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-ink/72">{label}</dt>
      <dd>
        <span className={`${shown} block text-base font-extrabold ${value ? tone : 'text-ink'}`}>{value || '–'}</span>
        <span className={`${shown} block text-xs text-ink/72`}>{line}</span>
      </dd>
    </div>
  );
}

type ZoneProps = {
  tone: string;
  /** Its part of the height, 0 to 1; a small one keeps room for its text. */
  share: number;
  name: string;
  amount: string | null;
  line: string;
  /** The entry is under it, so its text sits at the far side, the top. */
  end: boolean;
  children?: ReactNode;
};

function Zone({ tone, share, name, amount, line, end, children }: ZoneProps) {
  return (
    <div
      style={{ flexGrow: share * 10 }}
      className={`relative flex min-h-19 basis-0 flex-col px-3 py-2 text-ink transition-[flex-grow] duration-300 ${tone} ${end ? 'justify-start' : 'justify-end'}`}
    >
      <span className="text-xs font-semibold">{name}</span>
      {amount !== null && <span className="num text-lg leading-tight font-extrabold">{amount}</span>}
      <span className="num num-public text-xs">{line}</span>
      {children}
    </div>
  );
}

/** A dashed line across the loss, `at` percent of the way from the entry to the stop. Its label is on the right, the entry's on the left. */
function Level({ at, fromTop, label }: { at: number; fromTop: boolean; label: string }) {
  return (
    <div
      style={fromTop ? { top: `${at}%` } : { bottom: `${at}%` }}
      className="absolute inset-x-0 border-t-2 border-dashed border-ink"
    >
      <span className="num num-public absolute top-0 right-2 -translate-y-1/2 rounded-full bg-white px-2 text-xs/5 font-semibold text-ink">
        {label}
      </span>
    </div>
  );
}

/** What the trade makes at one to five times its risk, and at its own target. */
export function LadderTile({ calculator }: { calculator: Calculator }) {
  const t = useT(messages);
  const { inputs, calculation } = calculator;
  const { position, long, entry } = calculation;
  if (position === null) return null;
  const price = priceFormat(inputs, entry);
  const head = 'px-2 py-1 text-right text-xs font-semibold text-ink/72';
  return (
    <TileFrame title={t.ladder} aside="USDT" titleStyle="heading" className="!h-auto">
      <div className="-mx-2 mt-1 overflow-x-auto">
        <table aria-label={t.ladder} className="w-full text-sm">
          <thead>
            <tr>
              <th scope="col" className={`${head} !text-left`}>
                {t.ladderHead.target}
              </th>
              <th scope="col" className={head}>
                {t.ladderHead.move}
              </th>
              {entry !== null && (
                <th scope="col" className={head}>
                  {t.ladderHead.price}
                </th>
              )}
              <th scope="col" className={head}>
                {t.ladderHead.profit}
              </th>
              <th scope="col" className={head}>
                {t.ladderHead.net}
              </th>
            </tr>
          </thead>
          <tbody>
            {position.ladder.map((row) => (
              <tr key={row.multiple} aria-current={row.current || undefined} className={row.current ? 'bg-mist' : ''}>
                <th scope="row" className="num num-public rounded-l-xl px-2 py-1 text-left font-bold">
                  {figure(row.multiple, 0, 2)}R
                </th>
                <td className="num num-public px-2 py-1 text-right">
                  {long ? '+' : '−'}
                  {percent(row.move)}
                </td>
                {row.price !== null && <td className="num num-public px-2 py-1 text-right">{price(row.price)}</td>}
                <td className="num px-2 py-1 text-right">{signedFigure(row.gross)}</td>
                <td
                  className={`num rounded-r-xl px-2 py-1 text-right font-bold ${row.net < 0 ? 'text-pomegranate' : 'text-teal'}`}
                >
                  {signedFigure(row.net)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </TileFrame>
  );
}
