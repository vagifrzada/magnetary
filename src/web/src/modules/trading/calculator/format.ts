import type { CalculatorInputs } from '@magnetary/shared';
import { evaluate, type Calculation } from './compute';

// The calculator's figures are plain numbers in USDT, in the app's one number format ('1,492.54').

const formatters = new Map<string, Intl.NumberFormat>();

/** `least` to `most` decimals: 1492.537 → '1,492.54'. */
export function figure(value: number, least = 2, most = least): string {
  const key = `${least}:${most}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', { minimumFractionDigits: least, maximumFractionDigits: most });
    formatters.set(key, formatter);
  }
  return formatter.format(value);
}

/** '+90.00', '−30.00'. */
export const signedFigure = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${figure(Math.abs(value))}`;

/** 0.0201 → '2.01%'. */
export const percent = (fraction: number, decimals = 2) => `${figure(fraction * 100, decimals)}%`;

/** 3 → '1 : 3'. */
export const ratio = (reward: number) => `1 : ${figure(reward, 0, 2)}`;

const decimalsOf = (typed: string) => /[.,](\d+)$/.exec(typed.trim())?.[1]?.length ?? 0;

/** Enough decimals for four digits that matter, and never fewer than were typed in a price field. */
function priceDecimals(price: number, inputs: CalculatorInputs): number {
  const typed = Math.max(
    decimalsOf(inputs.entry),
    inputs.slMode === 'price' ? decimalsOf(inputs.sl) : 0,
    inputs.tpMode === 'price' ? decimalsOf(inputs.tp) : 0,
  );
  const needed = price > 0 ? 3 - Math.floor(Math.log10(price)) : 2;
  return Math.min(10, Math.max(2, typed, needed));
}

/** Prices of one trade, all with the entry's decimals. */
export function priceFormat(inputs: CalculatorInputs, entry: number | null): (price: number) => string {
  return (price) => figure(price, priceDecimals(entry ?? price, inputs));
}

export const quantityDecimals = (quantity: number) =>
  quantity > 0 ? Math.min(8, Math.max(0, 4 - Math.floor(Math.log10(quantity)))) : 0;

/** For the exchange: no grouping, a dot, and rounded down so the order never risks more than planned. */
export function forExchange(value: number, decimals = 2): string {
  const scale = 10 ** decimals;
  return (Math.floor(value * scale + 1e-7) / scale).toFixed(decimals);
}

/** For a field: no grouping and no zeros at the end. */
export function forField(value: number, decimals: number): string {
  const text = value.toFixed(decimals);
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

/** The inputs with `patch`. A new unit alone rewrites its field, so the trade stays the same. */
export function patched(
  inputs: CalculatorInputs,
  patch: Partial<CalculatorInputs>,
  now: Calculation,
): CalculatorInputs {
  const next = { ...inputs, ...patch };
  const decimals = priceDecimals(now.entry ?? 1, inputs);
  if (next.riskMode !== inputs.riskMode && patch.risk === undefined && now.risk !== null) {
    if (next.riskMode === 'usdt') next.risk = forField(now.risk, 2);
    else if (now.balance !== null) next.risk = forField((now.risk / now.balance) * 100, 4);
  }
  if (next.slMode !== inputs.slMode && patch.sl === undefined) {
    if (next.slMode === 'pct' && now.stopMove !== null) next.sl = forField(now.stopMove * 100, 4);
    if (next.slMode === 'price' && now.stopPrice !== null) next.sl = forField(now.stopPrice, decimals);
  }
  if (next.tpMode !== inputs.tpMode && patch.tp === undefined && now.targetMove !== null) {
    if (next.tpMode === 'pct') next.tp = forField(now.targetMove * 100, 4);
    if (next.tpMode === 'price' && now.targetPrice !== null) next.tp = forField(now.targetPrice, decimals);
    if (next.tpMode === 'r' && now.stopMove !== null) next.tp = forField(now.targetMove / now.stopMove, 2);
  }
  return next;
}

/** An arrow key moves the last digit typed by one, ten with Shift; null when the field holds no number. */
export function nudged(typed: string, up: boolean, large: boolean, whole: boolean): string | null {
  const value = evaluate(typed);
  if (value === null || !Number.isFinite(value)) return null;
  const decimals = whole ? 0 : decimalsOf(typed);
  const step = 10 ** -decimals * (large ? 10 : 1);
  const moved = Math.max(step, value + (up ? step : -step)).toFixed(decimals);
  return typed.includes(',') ? moved.replace('.', ',') : moved;
}
