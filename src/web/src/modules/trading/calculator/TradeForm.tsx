import { CALCULATOR_FIELD_MAX, type CalculatorInputs, type TradeSide } from '@magnetary/shared';
import { useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../lib/i18n';
import type { CalculatorField } from './compute';
import { CopyIcon, useCopy } from './copy';
import { fieldTexts, forField, grouped, nudged, percent, signedFigure } from './format';
import { messages } from './messages';
import { ChartPanel, type ChartReader } from './ReadChart';
import { SideArrow } from './SideArrow';
import { TickerPicker } from './TickerPicker';
import type { Calculator } from './useCalculator';

const WARNING = '-mx-1.5 mt-2 rounded-2xl bg-white px-3 py-2 text-sm font-semibold text-pomegranate';

type TradeFormProps = {
  calculator: Calculator;
  chart: ChartReader;
  /** What the day's loss limit says of this trade, when it says anything. */
  dayLimit: string | null;
};

/**
 * What the calculator is given. A value that has several forms (a price, a percent, a multiple of the risk) shows all of
 * them at once: the one typed is filled in, the others follow from it, and typing in one of those makes it the one.
 */
export function TradeForm({ calculator, chart, dayLimit }: TradeFormProps) {
  const t = useT(messages);
  const toast = useToast();
  const { inputs, calculation, change } = calculator;
  const { errors, long, leverage, position } = calculation;
  const texts = fieldTexts(inputs, calculation);
  const [toStop, toTarget] = long ? ['−', '+'] : ['+', '−'];

  const risk = (mode: CalculatorInputs['riskMode'], unit: string) => ({
    label: `${t.risk}, ${unit}`,
    typed: inputs.riskMode === mode ? inputs.risk : null,
    worked: texts.risk[mode],
    onType: (value: string) => change({ risk: value, riskMode: mode }),
  });
  const stop = (mode: CalculatorInputs['slMode'], unit: string) => ({
    label: `${t.stopLoss}, ${unit}`,
    typed: inputs.slMode === mode ? inputs.sl : null,
    worked: texts.sl[mode],
    onType: (value: string) => change({ sl: value, slMode: mode }),
  });
  const target = (mode: CalculatorInputs['tpMode'], unit: string) => ({
    label: `${t.takeProfit}, ${unit}`,
    typed: inputs.tpMode === mode ? inputs.tp : null,
    worked: texts.tp[mode],
    onType: (value: string) => change({ tp: value, tpMode: mode }),
  });
  const row = (name: CalculatorField, label: string) => ({
    label,
    error: errors[name] === undefined ? null : t.errors[errors[name]],
  });

  const liquidation = position?.liquidation ?? null;
  const fine =
    liquidation === null
      ? t.afterFees
      : `${t.afterFees} ${
          liquidation.price === null
            ? t.liquidationAway(percent(liquidation.distance))
            : t.liquidationAt(grouped(forField(liquidation.price, texts.decimals)))
        }`;

  // The prices a chart fills in wait for it.
  const waiting = chart.reading ? 'motion-safe:animate-pulse' : '';

  return (
    <section
      aria-label={t.form}
      className={`@container relative z-[1] flex flex-col gap-2.5 rounded-[26px] text-ink outline-offset-4 ${chart.over ? 'outline-2 outline-teal' : ''}`}
    >
      <div className="relative z-10 flex flex-wrap items-center gap-x-3.5 gap-y-1 rounded-[26px] bg-white px-4 py-2.5">
        <TickerPicker value={inputs.symbol} onPick={(symbol) => change({ symbol })} />
        <Direction value={inputs.side} onChange={(side) => change({ side })} />
        <button
          type="button"
          onClick={() => {
            calculator.reset();
            chart.reset();
            toast(t.resetDone);
          }}
          className="-mr-2 ml-auto min-h-11 rounded-full px-3 text-sm font-semibold text-teal outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal"
        >
          {t.reset}
        </button>
      </div>
      <ChartPanel calculator={calculator} chart={chart} />
      <div className="grid flex-1 grid-cols-2 gap-2.5 @xl:grid-cols-6">
        <ValueTile
          {...row('risk', t.risk)}
          tone="bg-butter @xl:col-span-3"
          main={<Cell large {...risk('usdt', 'USDT')} after="USDT" placeholder="0" />}
          others={<Cell {...risk('pct', '%')} after="%" placeholder="%" />}
          warning={dayLimit}
        />
        <ValueTile
          {...row('leverage', t.leverage)}
          tone="bg-lilac @xl:col-span-3"
          main={
            <Cell
              large
              label={t.leverage}
              typed={inputs.leverage}
              worked={texts.leverage.x}
              onType={(value) => change({ leverage: value })}
              after="x"
              placeholder="x"
              whole
            />
          }
          note={
            position !== null && !liquidation?.beforeStop && !liquidation?.nearStop && leverage !== null
              ? t.safeUpTo(position.safeLeverage)
              : null
          }
          warning={
            position === null
              ? null
              : liquidation?.beforeStop
                ? t.liquidatedFirst(position.safeLeverage)
                : liquidation?.nearStop
                  ? t.liquidatedNear
                  : null
          }
        />
        <ValueTile
          {...row('entry', t.entry)}
          tone={`col-span-2 bg-white ${waiting}`}
          action={<CopyPrice label={t.copyEntry} price={texts.entry.price} />}
          main={
            <Cell
              large
              label={t.entry}
              typed={inputs.entry}
              worked={texts.entry.price}
              onType={(value) => change({ entry: value })}
              placeholder={t.price}
            />
          }
        />
        <ValueTile
          {...row('sl', t.stopLoss)}
          tone={`bg-blush @xl:col-span-2 ${waiting}`}
          action={<CopyPrice label={t.copyStop} price={texts.sl.price} />}
          main={<Cell large {...stop('price', t.price)} placeholder={t.price} />}
          others={<Cell {...stop('pct', '%')} before={toStop} after="%" placeholder="%" />}
          money={position && signedFigure(-position.stop.net)}
        />
        <ValueTile
          {...row('tp', t.takeProfit)}
          tone={`bg-mint @xl:col-span-2 ${waiting}`}
          action={<CopyPrice label={t.copyTarget} price={texts.tp.price} />}
          main={<Cell large {...target('price', t.price)} placeholder={t.price} />}
          others={
            <>
              <Cell {...target('pct', '%')} before={toTarget} after="%" placeholder="%" />
              <Cell {...target('r', 'R')} after="R" placeholder="R" />
            </>
          }
          money={position?.target && signedFigure(position.target.net)}
        />
      </div>
      {position !== null && <p className="num num-public px-4 text-xs text-ink/72">{fine}</p>}
    </section>
  );
}

type ValueTileProps = {
  label: string;
  /** Its color and its place in the grid. */
  tone: string;
  error: string | null;
  /** The form the exchange takes, large: the money or the price. */
  main: ReactNode;
  /** The other forms of it. */
  others?: ReactNode;
  /** Beside the label. */
  action?: ReactNode;
  /** What it comes to, after fees. */
  money?: string | null;
  note?: string | null;
  warning?: string | null;
};

/** One value of the trade in a tile of its own color: the stop in the color of a loss, the target in that of a gain. */
function ValueTile({ label, tone, error, main, others, action, money, note, warning }: ValueTileProps) {
  return (
    <div role="group" aria-label={label} className={`flex min-w-0 flex-col rounded-[26px] px-4 pt-2 pb-3.5 ${tone}`}>
      <div className="flex min-h-11 items-center justify-between gap-1">
        <span className="text-sm leading-tight font-semibold text-ink/72">{label}</span>
        {action}
      </div>
      <div className="-mx-2.5 flex min-w-0 flex-wrap items-center gap-x-0.5 gap-y-1">
        {main}
        {others}
      </div>
      {note != null && (
        <p aria-live="polite" className="num num-public pt-1 text-sm text-ink/72">
          {note}
        </p>
      )}
      {money != null && <p className="num mt-auto pt-3 text-[22px] leading-tight font-extrabold">{money}</p>}
      {/* On white, as red can't be read on every tile's color. */}
      {error !== null && (
        <p role="alert" className={WARNING}>
          {error}
        </p>
      )}
      {warning != null && (
        <p aria-live="polite" className={`num ${WARNING}`}>
          {warning}
        </p>
      )}
    </div>
  );
}

type CellProps = {
  /** For a screen reader: the value and the unit. */
  label: string;
  /** What was typed here; null while this form only follows from another one. */
  typed: string | null;
  /** The value in this form as a plain number, '' when it can't be told. */
  worked: string;
  onType: (value: string) => void;
  before?: string;
  after?: string;
  placeholder?: string;
  /** Arrow keys go by whole numbers, whatever was typed. */
  whole?: boolean;
  /** The tile's figure. */
  large?: boolean;
};

/**
 * One form of a value, always a field. It reads with thousands separated and turns into the plain number (or the sum that
 * was typed, '1500 / 50') while it is edited, since a lone comma is a decimal point here. The up and down arrows move the
 * last digit, ten times as far with Shift.
 */
function Cell({
  label,
  typed,
  worked,
  onType,
  before,
  after,
  placeholder = '',
  whole = false,
  large = false,
}: CellProps) {
  const input = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  // A press that also focuses the field selects all of it; the next one puts the caret where it lands.
  const focusing = useRef(false);
  const text = editing || worked === '' ? (typed ?? worked) : grouped(worked);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    const next = nudged(text, event.key === 'ArrowUp', event.shiftKey, whole);
    if (next === null) return;
    event.preventDefault();
    onType(next);
  }

  return (
    <label
      className={`flex min-w-0 cursor-text items-center rounded-2xl px-2.5 whitespace-nowrap focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-teal ${
        large
          ? `h-13 font-extrabold tracking-[-0.02em] ${text.length > 10 ? 'text-xl' : text.length > 7 ? 'text-2xl' : 'text-[30px]'}`
          : `h-11 text-[17px] ${typed === null ? 'font-medium' : 'font-bold'}`
      } ${typed === null ? 'hover:bg-ink/7' : 'bg-ink/7'}`}
    >
      {before && text !== '' && <span aria-hidden="true">{before}</span>}
      <input
        ref={input}
        type="text"
        inputMode="decimal"
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        maxLength={CALCULATOR_FIELD_MAX}
        placeholder={placeholder}
        value={text}
        // As wide as its text, by a count of digits where the browser can't measure it.
        style={{ '--digits': Math.max(text.length || placeholder.length, 1) + 0.5 } as CSSProperties}
        onChange={(event) => onType(event.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => {
          setEditing(true);
          // Only while it still has the focus, as selecting its text would take the focus back.
          requestAnimationFrame(() => document.activeElement === input.current && input.current?.select());
        }}
        onBlur={() => setEditing(false)}
        onMouseDown={() => (focusing.current = !editing)}
        onMouseUp={(event) => {
          if (focusing.current) event.preventDefault();
          focusing.current = false;
        }}
        className="num field-sizing-content w-[calc(var(--digits)*1ch)] max-w-full min-w-[1ch] bg-transparent outline-none placeholder:text-[15px] placeholder:font-normal placeholder:text-ink/72 supports-[field-sizing:content]:w-auto"
      />
      {after && text !== '' && (
        <span aria-hidden="true" className={after === 'USDT' ? 'ml-1 text-sm font-medium text-ink/72' : ''}>
          {after}
        </span>
      )}
    </label>
  );
}

/** Copies a price as a plain number, whichever form it was typed in. */
function CopyPrice({ label, price }: { label: string; price: string }) {
  const copy = useCopy();
  if (price === '') return null;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => void copy(price)}
      className="grid size-11 shrink-0 place-items-center rounded-xl text-ink/72 outline-offset-[-2px] hover:text-ink focus-visible:outline-2 focus-visible:outline-teal"
    >
      <CopyIcon />
    </button>
  );
}

const SIDE_TONE: Record<TradeSide, string> = { long: 'peer-checked:bg-mint', short: 'peer-checked:bg-blush' };

/** Long or short: native radios, so the arrow keys move between them. */
function Direction({ value, onChange }: { value: TradeSide; onChange: (side: TradeSide) => void }) {
  const t = useT(messages);
  const name = useId();
  return (
    <div role="radiogroup" aria-label={t.direction} className="flex shrink-0 rounded-full bg-mist px-1 py-0.5">
      {(['long', 'short'] as const).map((side) => (
        <label key={side} className="py-0.5">
          <input
            type="radio"
            name={name}
            checked={value === side}
            onChange={() => onChange(side)}
            className="peer sr-only"
          />
          <span
            className={`flex h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold text-ink/72 peer-checked:text-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal peer-[:not(:checked)]:hover:bg-ink/7 ${SIDE_TONE[side]}`}
          >
            <SideArrow side={side} />
            {t.side[side]}
          </span>
        </label>
      ))}
    </div>
  );
}
