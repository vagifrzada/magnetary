import { z } from 'zod';
import { NOTE_MAX_LENGTH } from '../../notes';
import { DisplayCurrencyCode, IsoDate, Uuid } from '../../schemas';
import { baseCoin } from './coin';

export const TRADE_SIDES = ['long', 'short'] as const;
export const TRADING_STATS_KINDS = ['month', 'year', 'all'] as const;
export const TRADE_NOTE_MAX = 500;
export const MAX_LEVERAGE = 1000;
/** Images on one result, like a chart's screenshot; each is a file of one of these kinds, sent as it is. */
export const MAX_TRADE_IMAGES = 10;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const IMAGE_KINDS = ['image/png', 'image/jpeg', 'image/webp'];

const AMOUNT_MESSAGE = 'Use an amount up to 999,999,999.99, with up to 2 decimals.';
/** USD: up to 9 whole digits, so no sum of them leaves the safe integers. */
const SignedAmount = z.string().regex(/^-?\d{1,9}(\.\d{1,2})?$/, AMOUNT_MESSAGE);
const Amount = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/, AMOUNT_MESSAGE);
const PositiveAmount = Amount.refine((value) => /[1-9]/.test(value), 'Must be more than zero.');

const PERCENT_MESSAGE = 'Use a percent above 0 and up to 100, with up to 2 decimals.';
/** Above 0 and up to 100, with up to 2 decimals. */
const Percent = z
  .string()
  .regex(/^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/, PERCENT_MESSAGE)
  .refine((value) => /[1-9]/.test(value), PERCENT_MESSAGE);

const Coin = z
  .string()
  .transform(baseCoin)
  .pipe(z.string().regex(/^[A-Z0-9]{1,20}$/, 'Enter a coin, like BTC.'));
const Side = z.enum(TRADE_SIDES);
const Leverage = z.number().int().min(1).max(MAX_LEVERAGE);
/** All the images of the result, each sent before to `PUT /api/trading/images/<id>`. */
const ImageIds = z.array(Uuid).max(MAX_TRADE_IMAGES);

/**
 * One result in USD: a trade (`symbol` and `side`), or a whole day's (neither). `pnl` is the result before `fee`;
 * margin and leverage only stay on a trade.
 */
export const TradeCreate = z
  .strictObject({
    id: Uuid.optional(),
    date: IsoDate,
    symbol: Coin.nullable().optional(),
    side: Side.nullable().optional(),
    pnl: SignedAmount,
    fee: Amount.optional(),
    margin: PositiveAmount.nullable().optional(),
    leverage: Leverage.nullable().optional(),
    note: z.string().trim().max(TRADE_NOTE_MAX).optional(),
    imageIds: ImageIds.optional(),
  })
  .superRefine((trade, ctx) => {
    if (trade.symbol != null && trade.side == null)
      ctx.addIssue({ code: 'custom', path: ['side'], message: 'Pick long or short.' });
  });
/** What the web sends: the coin as typed. */
export type TradeCreate = z.input<typeof TradeCreate>;

/** `symbol: null` makes it a whole day's result, which also drops the side, margin and leverage. */
export const TradePatch = z
  .strictObject({
    date: IsoDate,
    symbol: Coin.nullable(),
    side: Side.nullable(),
    pnl: SignedAmount,
    fee: Amount,
    margin: PositiveAmount.nullable(),
    leverage: Leverage.nullable(),
    note: z.string().trim().max(TRADE_NOTE_MAX),
    imageIds: ImageIds,
  })
  .partial();
export type TradePatch = z.input<typeof TradePatch>;

/** The whole plan at once; null clears a number. With a percent for the daily loss limit, its amount is ignored. */
export const TradingPlanBody = z.strictObject({
  capital: PositiveAmount.nullable(),
  monthTarget: PositiveAmount.nullable(),
  dayLossLimit: PositiveAmount.nullable(),
  /** The daily loss limit as a share of the balance the day opens with. */
  dayRiskPercent: Percent.nullable(),
});
export type TradingPlanBody = z.infer<typeof TradingPlanBody>;

/** What the exchange shows now, in USD; it may be zero. */
export const TradingBalanceBody = z.strictObject({ balance: Amount });
export type TradingBalanceBody = z.infer<typeof TradingBalanceBody>;

export const TradingNoteBody = z.strictObject({ body: z.string().max(NOTE_MAX_LENGTH) });
export type TradingNoteBody = z.infer<typeof TradingNoteBody>;

/** The longest text a calculator field takes. */
export const CALCULATOR_FIELD_MAX = 40;
/** A calculator field as it was typed: '2.01', or a small sum like '1500 / 50'. */
const Typed = z.string().max(CALCULATOR_FIELD_MAX);
const OrderType = z.enum(['market', 'limit']);

/** What the position calculator is given. */
export const CalculatorInputs = z.strictObject({
  side: Side,
  riskMode: z.enum(['usdt', 'pct']),
  risk: Typed,
  slMode: z.enum(['pct', 'price']),
  sl: Typed,
  tpMode: z.enum(['r', 'pct', 'price']),
  tp: Typed,
  symbol: Typed,
  entry: Typed,
  leverage: Typed,
});
export type CalculatorInputs = z.infer<typeof CalculatorInputs>;

/** What it works with besides: the futures balance, the fees in % and the maintenance margin rate in %. */
export const CalculatorCosts = z.strictObject({
  balance: Typed,
  makerFee: Typed,
  takerFee: Typed,
  entryOrder: OrderType,
  tpOrder: OrderType,
  bnbDiscount: z.boolean(),
  /** The size shrinks until the loss at the stop, fees included, is the money to lose. */
  fitFees: z.boolean(),
  mmr: Typed,
});
export type CalculatorCosts = z.infer<typeof CalculatorCosts>;

/** Keeps a position worked out in the calculator, to log its result later. The server never reads the numbers. */
export const SetupCreate = z.strictObject({ id: Uuid.optional(), inputs: CalculatorInputs, costs: CalculatorCosts });
export type SetupCreate = z.infer<typeof SetupCreate>;

export const TradingMonthQuery = z.object({ currency: DisplayCurrencyCode });

/** `period` is a month or a year key; missing means the current one, and `all` takes none. */
export const TradingStatsQuery = z.object({
  kind: z.enum(TRADING_STATS_KINDS),
  period: z.string().optional(),
  currency: DisplayCurrencyCode,
});
