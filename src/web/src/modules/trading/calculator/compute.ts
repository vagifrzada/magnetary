import type { CalculatorCosts, CalculatorInputs } from '@magnetary/shared';

// The position calculator's math, ported as it was from the owner's own page (futures-calculator.html). It sizes a trade
// and never touches stored money, so it works in plain numbers; what is kept or logged goes back through cents.

export const DEFAULT_INPUTS: CalculatorInputs = {
  side: 'long',
  riskMode: 'usdt',
  risk: '30',
  slMode: 'pct',
  sl: '2.01',
  tpMode: 'r',
  tp: '3',
  symbol: '',
  entry: '',
  leverage: '10',
};

/** Binance USDⓈ-M: 0.02 % maker, 0.05 % taker. An empty balance means the capital in the trading plan. */
export const DEFAULT_COSTS: CalculatorCosts = {
  balance: '',
  makerFee: '0.02',
  takerFee: '0.05',
  entryOrder: 'market',
  tpOrder: 'market',
  bnbDiscount: false,
  fitFees: false,
  mmr: '0.5',
};

/** The most Binance gives. */
export const TOP_LEVERAGE = 125;
export const R_PRESETS = [1, 1.5, 2, 3, 4, 5];

/**
 * One number as typed. One separator used once is a decimal point ('2,01' or '2.01'); of both kinds the last one is
 * ('1.492,54' or '1,492.54'); one kind used several times is grouping ('1.000.000').
 */
function readNumber(token: string): number {
  const commas = token.split(',').length - 1;
  const dots = token.split('.').length - 1;
  let plain = token;
  if (commas > 0 && dots > 0) {
    const decimal = token.lastIndexOf(',') > token.lastIndexOf('.') ? ',' : '.';
    if ((decimal === ',' ? commas : dots) > 1) return NaN;
    plain = plain.replaceAll(decimal === ',' ? '.' : ',', '').replace(decimal, '.');
  } else if (commas > 1 || dots > 1) {
    plain = plain.replace(/[.,]/g, '');
  } else {
    plain = plain.replace(',', '.');
  }
  return /^(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : NaN;
}

/**
 * What a field holds: null when it is empty, NaN when it can't be read, else the number. Small sums work as in Numi:
 * '30*2', '1500 / 50', '(2+3)*4'.
 */
export function evaluate(input: string): number | null {
  const source = input
    .replace(/usdt|\$|%/gi, '')
    .replace(/\s*x\s*$/i, '')
    .replace(/[×x]/gi, '*')
    .replace(/÷/g, '/')
    .replace(/[−–—]/g, '-')
    .trim();
  if (source === '') return null;

  const tokens: (number | string)[] = [];
  const next = /\s*(?:(\d[\d.,]*|[.,]\d+)|([-+*/()]))\s*/y;
  while (next.lastIndex < source.length) {
    const match = next.exec(source);
    if (match === null) return NaN;
    tokens.push(match[1] !== undefined ? readNumber(match[1]) : match[2]!);
  }

  // NaN stands for anything wrong and stays NaN through every step.
  let at = 0;
  function sum(): number {
    let value = product();
    while (tokens[at] === '+' || tokens[at] === '-') value += tokens[at++] === '+' ? product() : -product();
    return value;
  }
  function product(): number {
    let value = factor();
    while (tokens[at] === '*' || tokens[at] === '/') value = tokens[at++] === '*' ? value * factor() : value / factor();
    return value;
  }
  function factor(): number {
    const token = tokens[at++];
    if (typeof token === 'number') return token;
    if (token === '-') return -factor();
    if (token === '+') return factor();
    if (token !== '(') return NaN;
    const value = sum();
    return tokens[at++] === ')' ? value : NaN;
  }

  const value = sum();
  return at === tokens.length && Number.isFinite(value) ? value : NaN;
}

/** How far the price can move against an isolated position before it is liquidated, as a fraction of the entry. */
function liquidationDistance(long: boolean, leverage: number, mmr: number): number {
  return long ? 1 - (1 - 1 / leverage) / (1 - mmr) : (1 + 1 / leverage) / (1 + mmr) - 1;
}

/** The highest whole leverage that keeps the liquidation strictly past the stop. */
function safeLeverage(long: boolean, stop: number, mmr: number): number {
  const gap = long ? 1 - (1 - stop) * (1 - mmr) : (1 + stop) * (1 + mmr) - 1;
  if (gap <= 0) return TOP_LEVERAGE;
  const most = 1 / gap;
  const whole = Math.abs(most - Math.round(most)) < 1e-9 ? Math.round(most) - 1 : Math.floor(most);
  return Math.max(1, Math.min(TOP_LEVERAGE, whole));
}

export type CalculatorField = 'risk' | 'sl' | 'tp' | 'entry' | 'leverage';

/** What is wrong with a field; the page has the words. `stopAbove` and the like say where a price wrongly is. */
export type CalculatorError =
  | 'amount'
  | 'noBalance'
  | 'wholeBalance'
  | 'stop'
  | 'stopTooFar'
  | 'stopNeedsEntry'
  | 'stopAbove'
  | 'stopBelow'
  | 'target'
  | 'targetNeedsEntry'
  | 'targetAbove'
  | 'targetBelow'
  | 'targetTooFar'
  | 'price'
  | 'leverageLow'
  | 'leverageHigh';

/** Where the position closes and what is left; `price` only with an entry price. */
export type Exit = { move: number; gross: number; fees: number; net: number; price: number | null };

export type Liquidation = {
  distance: number;
  price: number | null;
  /** The stop would never be reached. */
  beforeStop: boolean;
  /** Close enough behind the stop for a fast move to skip it. */
  nearStop: boolean;
};

export type Position = {
  /** The order's value in USDT, not the margin. */
  size: number;
  /** In coins, with an entry price. */
  quantity: number | null;
  margin: number | null;
  /** The loss at the stop; `gross`, `fees` and `net` are all positive. */
  stop: Exit;
  target: Exit | null;
  rewardToRisk: number | null;
  rewardToRiskNet: number | null;
  safeLeverage: number;
  /** Null without leverage, and for a long at 1x, which can't be liquidated. */
  liquidation: Liquidation | null;
  riskOfBalance: number | null;
  marginOfBalance: number | null;
  ladder: (Exit & { multiple: number; current: boolean })[];
};

export type Calculation = {
  long: boolean;
  errors: Partial<Record<CalculatorField, CalculatorError>>;
  balance: number | null;
  entry: number | null;
  /** The money to lose, in USDT. */
  risk: number | null;
  /** The moves to the stop and to the target as fractions of the entry, and their prices with one. */
  stopMove: number | null;
  stopPrice: number | null;
  targetMove: number | null;
  targetPrice: number | null;
  leverage: number | null;
  /** Null until there is a risk and a stop. */
  position: Position | null;
};

const usable = (value: number | null): value is number => value !== null && Number.isFinite(value) && value > 0;

/** A percentage field as a fraction; anything unreadable counts as none. */
function rate(field: string): number {
  const value = evaluate(field);
  return usable(value) ? value / 100 : 0;
}

/** Works the whole trade out: the loss first, then the profit. */
export function compute(inputs: CalculatorInputs, costs: CalculatorCosts): Calculation {
  const errors: Calculation['errors'] = {};
  const long = inputs.side === 'long';
  const discount = costs.bnbDiscount ? 0.9 : 1;
  const maker = rate(costs.makerFee) * discount;
  const taker = rate(costs.takerFee) * discount;
  /** Fractions of the order's value. */
  const fees = {
    entry: costs.entryOrder === 'limit' ? maker : taker,
    // A stop fills as a market order.
    stop: taker,
    target: costs.tpOrder === 'limit' ? maker : taker,
  };
  const mmr = Math.min(rate(costs.mmr), 0.5);
  const typedBalance = evaluate(costs.balance);
  const balance = usable(typedBalance) ? typedBalance : null;

  let entry: number | null = null;
  const typedEntry = evaluate(inputs.entry);
  if (usable(typedEntry)) entry = typedEntry;
  else if (typedEntry !== null) errors.entry = 'price';

  let risk: number | null = null;
  const typedRisk = evaluate(inputs.risk);
  if (typedRisk !== null) {
    if (!usable(typedRisk)) errors.risk = 'amount';
    else if (inputs.riskMode === 'usdt') risk = typedRisk;
    else if (balance === null) errors.risk = 'noBalance';
    else if (typedRisk >= 100) errors.risk = 'wholeBalance';
    else risk = (balance * typedRisk) / 100;
  }

  let stopMove: number | null = null;
  let stopPrice: number | null = null;
  const typedStop = evaluate(inputs.sl);
  if (typedStop !== null) {
    if (!usable(typedStop)) {
      errors.sl = 'stop';
    } else if (inputs.slMode === 'price') {
      if (entry === null) {
        errors.sl = 'stopNeedsEntry';
      } else {
        const move = (long ? entry - typedStop : typedStop - entry) / entry;
        if (move <= 0) errors.sl = long ? 'stopAbove' : 'stopBelow';
        else [stopMove, stopPrice] = [move, typedStop];
      }
    } else if (typedStop >= 100) {
      errors.sl = 'stopTooFar';
    } else {
      stopMove = typedStop / 100;
      if (entry !== null) stopPrice = entry * (long ? 1 - stopMove : 1 + stopMove);
    }
  }

  let targetMove: number | null = null;
  let targetPrice: number | null = null;
  const typedTarget = evaluate(inputs.tp);
  if (typedTarget !== null) {
    if (!usable(typedTarget)) {
      errors.tp = 'target';
    } else if (inputs.tpMode === 'price') {
      if (entry === null) {
        errors.tp = 'targetNeedsEntry';
      } else {
        const move = (long ? typedTarget - entry : entry - typedTarget) / entry;
        if (move <= 0) errors.tp = long ? 'targetBelow' : 'targetAbove';
        else [targetMove, targetPrice] = [move, typedTarget];
      }
    } else {
      const move = inputs.tpMode === 'pct' ? typedTarget / 100 : stopMove === null ? null : typedTarget * stopMove;
      if (move !== null && !long && move >= 1) {
        errors.tp = 'targetTooFar';
      } else if (move !== null) {
        targetMove = move;
        if (entry !== null) targetPrice = entry * (long ? 1 + move : 1 - move);
      }
    }
  }

  let leverage: number | null = null;
  const typedLeverage = evaluate(inputs.leverage);
  if (typedLeverage !== null) {
    if (!Number.isFinite(typedLeverage) || typedLeverage < 1) errors.leverage = 'leverageLow';
    else if (typedLeverage > TOP_LEVERAGE) errors.leverage = 'leverageHigh';
    else leverage = typedLeverage;
  }

  const found = { long, errors, balance, entry, risk, stopMove, stopPrice, targetMove, targetPrice, leverage };
  if (risk === null || stopMove === null) return { ...found, position: null };

  const stopExit = long ? 1 - stopMove : 1 + stopMove;
  const stopFeeRate = fees.entry + stopExit * fees.stop;
  const size = risk / (costs.fitFees ? stopMove + stopFeeRate : stopMove);
  const margin = leverage === null ? null : size / leverage;

  const targetAt = (move: number): Exit => {
    const exit = long ? 1 + move : 1 - move;
    const gross = size * move;
    const paid = size * (fees.entry + exit * fees.target);
    return {
      move,
      gross,
      fees: paid,
      net: gross - paid,
      price: entry === null ? null : entry * exit,
    };
  };

  let liquidation: Liquidation | null = null;
  if (leverage !== null) {
    const distance = liquidationDistance(long, leverage, mmr);
    if (!long || distance < 1) {
      const beforeStop = distance <= stopMove + 1e-12;
      liquidation = {
        distance,
        price: entry === null ? null : entry * (long ? 1 - distance : 1 + distance),
        beforeStop,
        nearStop: !beforeStop && distance <= stopMove * 1.25,
      };
    }
  }

  const lost = size * stopMove;
  const stop: Exit = {
    move: stopMove,
    gross: lost,
    fees: size * stopFeeRate,
    net: lost + size * stopFeeRate,
    price: stopPrice,
  };
  const target = targetMove === null ? null : { ...targetAt(targetMove), price: targetPrice };
  const rewardToRisk = targetMove === null ? null : targetMove / stopMove;
  const isCurrent = (multiple: number) => rewardToRisk !== null && Math.abs(multiple - rewardToRisk) < 1e-9;
  const multiples = [1, 2, 3, 4, 5];
  if (rewardToRisk !== null && !multiples.some(isCurrent)) multiples.push(rewardToRisk);
  // A constant, as the closures below can't tell that `stopMove` is set by now.
  const risked = stopMove;

  return {
    ...found,
    position: {
      size,
      quantity: entry === null ? null : size / entry,
      margin,
      stop,
      target,
      rewardToRisk,
      rewardToRiskNet: target === null ? null : target.net / stop.net,
      safeLeverage: safeLeverage(long, stopMove, mmr),
      liquidation,
      riskOfBalance: balance === null ? null : risk / balance,
      marginOfBalance: balance === null || margin === null ? null : margin / balance,
      ladder: multiples
        .sort((a, b) => a - b)
        // A short can't gain 100 % or more.
        .filter((multiple) => long || multiple * risked < 1)
        .map((multiple) => ({ multiple, current: isCurrent(multiple), ...targetAt(multiple * risked) })),
    },
  };
}
