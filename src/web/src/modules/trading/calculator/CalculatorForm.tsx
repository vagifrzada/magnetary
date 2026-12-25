import { baseCoin, CALCULATOR_FIELD_MAX } from '@magnetary/shared';
import { useId, type KeyboardEvent, type ReactNode } from 'react';
import { Field, TextInput, TILE_PILL_CLASS, type ControlProps } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../lib/i18n';
import { DEFAULT_INPUTS, evaluate, R_PRESETS, TOP_LEVERAGE, type CalculatorField } from './compute';
import { figure, nudged, percent, priceFormat, ratio } from './format';
import { messages } from './messages';
import type { Calculator } from './useCalculator';

type CalculatorFormProps = { calculator: Calculator; coins: string[] };

/** What the calculator is given, in the owner's order: the loss first, then the profit, then the order itself. */
export function CalculatorForm({ calculator, coins }: CalculatorFormProps) {
  const t = useT(messages);
  const toast = useToast();
  const { inputs, calculation, change } = calculator;
  const { errors, long, risk, balance, stopMove, stopPrice, targetMove, targetPrice, position } = calculation;
  const price = priceFormat(inputs, calculation.entry);
  const errorOf = (field: CalculatorField) => (errors[field] === undefined ? null : t.errors[errors[field]]);
  const target = evaluate(inputs.tp);
  const leverage = evaluate(inputs.leverage);

  let riskHint = '';
  if (risk !== null && inputs.riskMode === 'pct') riskHint = `${figure(risk)} USDT`;
  else if (risk !== null && balance !== null) riskHint = t.shareOfBalance(percent(risk / balance));

  let stopHint = '';
  if (stopMove !== null && inputs.slMode === 'price')
    stopHint = (long ? t.belowEntry : t.aboveEntry)(percent(stopMove));
  else if (stopPrice !== null) stopHint = t.priceIs(price(stopPrice));

  const targetHint = [
    targetMove !== null && inputs.tpMode !== 'pct' && percent(targetMove),
    position !== null && position.rewardToRisk !== null && inputs.tpMode !== 'r' && ratio(position.rewardToRisk),
    targetPrice !== null && inputs.tpMode !== 'price' && t.priceIs(price(targetPrice)),
  ]
    .filter(Boolean)
    .join(' · ');

  const field = (name: 'risk' | 'sl' | 'tp' | 'entry' | 'leverage') => ({
    value: inputs[name],
    onChange: (value: string) => change({ [name]: value }),
    whole: name === 'leverage',
  });

  return (
    <section aria-label={t.form} className="flex min-w-0 flex-col gap-3.5 rounded-[26px] bg-white p-4">
      <div className="flex items-center gap-2">
        <Choices
          label={t.direction}
          value={inputs.side}
          onChange={(side) => change({ side })}
          options={{ long: `📈 ${t.side.long}`, short: `📉 ${t.side.short}` }}
          wide
        />
        <button
          type="button"
          onClick={() => {
            calculator.replace(DEFAULT_INPUTS);
            toast(t.resetDone);
          }}
          className={TILE_PILL_CLASS}
        >
          {t.reset}
        </button>
      </div>
      <Rule number={1} title={t.lossFirst}>
        <Field label={t.risk} hint={riskHint} error={errorOf('risk')}>
          {(control) => (
            <NumberInput {...control} {...field('risk')} room="pr-28">
              <Choices
                label={t.riskUnit}
                value={inputs.riskMode}
                onChange={(riskMode) => change({ riskMode })}
                options={{ usdt: 'USDT', pct: '%' }}
              />
            </NumberInput>
          )}
        </Field>
        <Field label={t.stopLoss} hint={stopHint} error={errorOf('sl')}>
          {(control) => (
            <NumberInput {...control} {...field('sl')} room="pr-28">
              <Choices
                label={t.stopUnit}
                value={inputs.slMode}
                onChange={(slMode) => change({ slMode })}
                options={{ pct: '%', price: t.price }}
              />
            </NumberInput>
          )}
        </Field>
      </Rule>
      <Rule number={2} title={t.thenProfit}>
        <Field label={t.takeProfit} hint={targetHint} error={errorOf('tp')}>
          {(control) => (
            <NumberInput {...control} {...field('tp')} room="pr-36">
              <Choices
                label={t.targetUnit}
                value={inputs.tpMode}
                onChange={(tpMode) => change({ tpMode })}
                options={{ r: 'R', pct: '%', price: t.price }}
              />
            </NumberInput>
          )}
        </Field>
        <div role="group" aria-label={t.presets} className="grid grid-cols-6 gap-1.5">
          {R_PRESETS.map((multiple) => (
            <Chip
              key={multiple}
              picked={inputs.tpMode === 'r' && target === multiple}
              onPick={() => change({ tpMode: 'r', tp: String(multiple) })}
            >
              1:{multiple}
            </Chip>
          ))}
        </div>
      </Rule>
      <Rule title={t.order} aside={t.optional}>
        <div className="grid grid-cols-[2fr_3fr] gap-2.5">
          <Field label={t.coin}>
            {(control) => (
              <TextInput
                {...control}
                type="text"
                value={inputs.symbol}
                onChange={(event) => change({ symbol: event.target.value })}
                placeholder="BTC"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={CALCULATOR_FIELD_MAX}
                className="!h-11"
              />
            )}
          </Field>
          <Field label={t.entry} error={errorOf('entry')}>
            {(control) => (
              <NumberInput {...control} {...field('entry')}>
                USDT
              </NumberInput>
            )}
          </Field>
        </div>
        {coins.length > 0 && (
          <div role="group" aria-label={t.usualCoins} className="flex flex-wrap gap-x-1.5 gap-y-3">
            {coins.map((coin) => (
              <Chip key={coin} picked={baseCoin(inputs.symbol) === coin} onPick={() => change({ symbol: coin })}>
                {coin}
              </Chip>
            ))}
          </div>
        )}
        <Field label={t.leverage} error={errorOf('leverage')}>
          {(control) => (
            <div className="flex items-center gap-3">
              <div className="w-24 shrink-0">
                <NumberInput {...control} {...field('leverage')} room="pr-8">
                  x
                </NumberInput>
              </div>
              <input
                type="range"
                aria-label={t.leverageSlider}
                min={1}
                max={TOP_LEVERAGE}
                value={Math.min(TOP_LEVERAGE, Math.max(1, Math.round(leverage || 1)))}
                onChange={(event) => change({ leverage: event.target.value })}
                className="h-11 min-w-0 flex-1 accent-teal"
              />
            </div>
          )}
        </Field>
      </Rule>
    </section>
  );
}

type RuleProps = { number?: number; title: string; aside?: string; children: ReactNode };

/** One step of the form: the owner's two rules have a number, the order's details don't. */
function Rule({ number, title, aside, children }: RuleProps) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 border-t border-ink/10 pt-3.5">
      <div className="flex items-center gap-2">
        {number !== undefined && (
          <span
            aria-hidden="true"
            className="grid size-5 shrink-0 place-items-center rounded-full bg-ink text-xs font-bold text-white"
          >
            {number}
          </span>
        )}
        <h2 id={id} className="text-sm font-extrabold text-ink">
          {title}
        </h2>
        {aside && <span className="ml-auto text-xs text-ink/72">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

/** A small shortcut that fills a field; it reaches past its pill, so a finger has 44 px. */
function Chip({ picked, onPick, children }: { picked: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      onClick={onPick}
      className={`num num-public relative h-8 rounded-full px-2.5 text-xs font-semibold outline-offset-2 after:absolute after:inset-x-0 after:-inset-y-1.5 focus-visible:outline-2 focus-visible:outline-teal ${
        picked ? 'bg-ink text-white' : 'bg-mist text-ink'
      }`}
    >
      {children}
    </button>
  );
}

type ChoicesProps<Value extends string> = {
  label: string;
  value: Value;
  onChange: (value: Value) => void;
  /** Each choice's name, in the order they are shown. */
  options: Record<Value, string>;
  /** A row of its own rather than the unit inside a field. */
  wide?: boolean;
};

/** A few exclusive choices as one pill: native radios, so the arrow keys move between them. */
function Choices<Value extends string>({ label, value, onChange, options, wide = false }: ChoicesProps<Value>) {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`flex rounded-full bg-mist ${wide ? 'h-11 min-w-0 flex-1 p-1' : 'h-7'}`}
    >
      {(Object.entries(options) as [Value, string][]).map(([choice, text]) => (
        // The label reaches past the pill, so a finger has 44 px.
        <label key={choice} className={`relative ${wide ? '-my-1 flex-1 py-1' : '-my-2 py-2'}`}>
          <input
            type="radio"
            name={name}
            checked={value === choice}
            onChange={() => onChange(choice)}
            className="peer sr-only"
          />
          <span
            className={`flex h-full items-center justify-center rounded-full font-semibold whitespace-nowrap text-ink/72 peer-checked:bg-ink peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal peer-[:not(:checked)]:hover:text-ink ${wide ? 'px-3 text-sm' : 'px-2.5 text-xs'}`}
          >
            {text}
          </span>
        </label>
      ))}
    </div>
  );
}

type NumberInputProps = ControlProps & {
  value: string;
  onChange: (value: string) => void;
  /** At the field's end: its unit, or the units to pick from. */
  children: ReactNode;
  /** The padding that keeps the text clear of it. */
  room?: string;
  placeholder?: string;
  /** Arrow keys go by whole numbers, whatever was typed. */
  whole?: boolean;
};

/**
 * A number with its unit at the end. It takes a comma or a dot and small sums ('1500 / 50'); the up and down arrows
 * move the last digit typed, ten times as far with Shift.
 */
export function NumberInput({
  value,
  onChange,
  children,
  room = 'pr-15',
  whole = false,
  ...control
}: NumberInputProps) {
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    const next = nudged(value, event.key === 'ArrowUp', event.shiftKey, whole);
    if (next === null) return;
    event.preventDefault();
    onChange(next);
  }
  return (
    <div className="relative">
      <TextInput
        {...control}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        maxLength={CALCULATOR_FIELD_MAX}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        className={`num !h-11 ${room}`}
      />
      {typeof children === 'string' ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-sm font-medium text-ink/72"
        >
          {children}
        </span>
      ) : (
        <div className="absolute top-1/2 right-2 -translate-y-1/2">{children}</div>
      )}
    </div>
  );
}
