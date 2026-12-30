import { CALCULATOR_FIELD_MAX, type CalculatorInputs, type TradeSide } from '@magnetary/shared';
import { useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../lib/i18n';
import { DEFAULT_INPUTS, type CalculatorField } from './compute';
import { CopyIcon, useCopy } from './copy';
import { fieldTexts, forField, grouped, nudged, percent, signedFigure } from './format';
import { messages } from './messages';
import { ChartAnswer, type ChartReader } from './ReadChart';
import { TickerPicker } from './TickerPicker';
import type { Calculator } from './useCalculator';

const LINE = 'border-t border-ink/10';
const NOTE = 'col-span-full pb-2.5 text-sm font-semibold';

type TradeFormProps = {
  calculator: Calculator;
  chart: ChartReader;
  /** What the day's loss limit says of this trade, when it says anything. */
  dayLimit: string | null;
};

/**
 * What the calculator is given. A value that has several forms (a price, a percent, a multiple of the risk) shows all of
 * them at once: the one typed is filled in gray, the others follow from it, and typing in one of those makes it the one.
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

  return (
    <section
      aria-label={t.form}
      className={`@container relative z-[1] rounded-[26px] bg-white px-4 pt-4 pb-3.5 text-ink @xl/page:px-7 ${chart.over ? 'outline-2 outline-teal' : ''}`}
    >
      <div className="flex items-center gap-3.5 pb-3.5">
        <TickerPicker value={inputs.symbol} onPick={(symbol) => change({ symbol })} />
        <Direction value={inputs.side} onChange={(side) => change({ side })} />
        <button
          type="button"
          onClick={() => {
            calculator.replace(DEFAULT_INPUTS);
            chart.reset();
            toast(t.resetDone);
          }}
          className="-mr-3 ml-auto min-h-11 rounded-full px-3 text-sm font-semibold text-teal outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal"
        >
          {t.reset}
        </button>
      </div>
      <ChartAnswer calculator={calculator} chart={chart} />
      <Row
        {...row('risk', t.risk)}
        main={<Cell {...risk('usdt', 'USDT')} after="USDT" />}
        others={<Cell {...risk('pct', '%')} after="%" placeholder="%" />}
        note={dayLimit}
      />
      <Row
        {...row('leverage', t.leverage)}
        main={
          <Cell
            label={t.leverage}
            typed={inputs.leverage}
            worked={texts.leverage.x}
            onType={(value) => change({ leverage: value })}
            after="x"
            placeholder="x"
            whole
          />
        }
      >
        {position !== null && (
          <p
            aria-live="polite"
            className={`num num-public col-start-2 text-right text-sm @xl:col-span-3 @xl:col-start-3 @xl:pl-3 @xl:text-left ${
              liquidation?.beforeStop
                ? 'font-semibold text-pomegranate'
                : liquidation?.nearStop
                  ? 'font-semibold'
                  : 'text-ink/72'
            }`}
          >
            {liquidation?.beforeStop
              ? t.liquidatedFirst(position.safeLeverage)
              : liquidation?.nearStop
                ? t.liquidatedNear
                : leverage !== null && t.safeUpTo(position.safeLeverage)}
          </p>
        )}
      </Row>
      <Row
        {...row('entry', t.entry)}
        main={
          <>
            <Cell
              label={t.entry}
              typed={inputs.entry}
              worked={texts.entry.price}
              onType={(value) => change({ entry: value })}
              placeholder={t.price}
            />
            <CopyPrice label={t.copyEntry} price={texts.entry.price} />
          </>
        }
      />
      <Row
        {...row('sl', t.stopLoss)}
        main={
          <>
            <Cell {...stop('price', t.price)} placeholder={t.price} />
            <CopyPrice label={t.copyStop} price={texts.sl.price} />
          </>
        }
        others={<Cell {...stop('pct', '%')} before={toStop} after="%" placeholder="%" />}
        money={position && signedFigure(-position.stop.net)}
      />
      <Row
        {...row('tp', t.takeProfit)}
        main={
          <>
            <Cell {...target('price', t.price)} placeholder={t.price} />
            <CopyPrice label={t.copyTarget} price={texts.tp.price} />
          </>
        }
        others={
          <>
            <Cell {...target('pct', '%')} before={toTarget} after="%" placeholder="%" />
            <Cell {...target('r', 'R')} after="R" placeholder="R" />
          </>
        }
        money={position?.target && signedFigure(position.target.net)}
      />
      <p className={`num num-public min-h-8 pt-3 text-xs text-ink/72 ${LINE}`}>{position !== null && fine}</p>
    </section>
  );
}

type RowProps = {
  label: string;
  error: string | null;
  /** The form the exchange takes: the money or the price. */
  main: ReactNode;
  /** The other forms of it, each in its own column. */
  others?: ReactNode;
  /** What it comes to, after fees. */
  money?: string | null;
  /** A warning about it, under it. */
  note?: string | null;
  children?: ReactNode;
};

/** One value of the trade: a line on a desktop; on a phone its forms sit under its name. */
function Row({ label, error, main, others, money, note, children }: RowProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1.5 py-2 @xl:grid-cols-[minmax(0,1.2fr)_11rem_6rem_4.75rem_minmax(5.25rem,0.7fr)] ${LINE}`}
    >
      <span className="text-[15px] leading-tight font-medium">{label}</span>
      {money != null && (
        <span className="num text-right text-xl font-bold @xl:col-start-5 @xl:row-start-1">{money}</span>
      )}
      <div className="col-start-1 flex min-w-0 items-center @xl:col-start-2 @xl:row-start-1">{main}</div>
      {others && <div className="flex items-center @xl:contents">{others}</div>}
      {children}
      {error !== null && (
        <p role="alert" className={`${NOTE} text-pomegranate`}>
          {error}
        </p>
      )}
      {note != null && <p className={`num ${NOTE} text-pomegranate`}>{note}</p>}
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
};

/**
 * One form of a value, always a field. It reads with thousands separated and turns into the plain number (or the sum that
 * was typed, '1500 / 50') while it is edited, since a lone comma is a decimal point here. The up and down arrows move the
 * last digit, ten times as far with Shift.
 */
function Cell({ label, typed, worked, onType, before, after, placeholder = '', whole = false }: CellProps) {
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
      className={`flex h-11 min-w-0 cursor-text items-center justify-self-start rounded-xl px-3 whitespace-nowrap focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-teal ${
        text.length > 9 ? 'text-[15px]' : 'text-lg'
      } ${typed === null ? 'font-medium hover:bg-ink/7' : 'bg-mist font-bold'}`}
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
    <div role="radiogroup" aria-label={t.direction} className="flex shrink-0">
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
            className={`flex h-10 items-center rounded-full px-4 text-sm font-semibold text-ink/72 peer-checked:text-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal peer-[:not(:checked)]:hover:bg-ink/7 ${SIDE_TONE[side]}`}
          >
            {t.side[side]}
          </span>
        </label>
      ))}
    </div>
  );
}
