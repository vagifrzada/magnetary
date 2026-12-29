import type { DisplayCurrency } from '../../money';
import type { PeriodKind } from '../../periods';
import type { CalculatorCosts, CalculatorInputs, TRADE_SIDES, TRADING_STATS_KINDS } from './schemas';

// Trading results. The counting rules are in docs/superpowers/specs/2026-12-23-trading-design.md. Everything about one
// trade is in USD cents; every sum is in the display currency's minor units.

export type TradeSide = (typeof TRADE_SIDES)[number];
export type TradingStatsKind = (typeof TRADING_STATS_KINDS)[number];

export type TradeView = {
  id: string;
  date: string;
  /** The coin, 'BTC'; null for a whole day's result. */
  symbol: string | null;
  side: TradeSide | null;
  /** Before fees. */
  pnlMinor: number;
  feeMinor: number;
  /** `pnlMinor` less `feeMinor`. */
  netMinor: number;
  marginMinor: number | null;
  leverage: number | null;
  /** '' when none. */
  note: string;
  /** In the order they were added; each file is at `/api/trading/images/<id>`. */
  imageIds: string[];
};

/** In USD cents; null for a number that isn't set. */
export type TradingPlanView = {
  capitalMinor: number | null;
  monthTargetMinor: number | null;
  /** Today's: `dayRiskBp` of the balance today opened with, or the fixed amount. */
  dayLossLimitMinor: number | null;
  /** The limit as a share of the balance, in hundredths of a percent; null for a fixed amount. */
  dayRiskBp: number | null;
  /** Where the balance starts since it was set by hand; null while it starts from the capital. */
  balanceStartMinor: number | null;
};

/** The account as of today, in the display currency, whichever month is asked for. */
export type TradingBalanceView = {
  /** What it holds: the plan's capital, or the balance last set by hand, plus the results since. Null without either. */
  minor: number | null;
  /** The same in USD cents. */
  usdMinor: number | null;
  /** The profit after fees of the week (Monday first), the month and the year today is in. */
  weekMinor: number;
  monthMinor: number;
  yearMinor: number;
  /** In USD cents: what the results before today came to. */
  usdBeforeTodayMinor: number;
};

/** Today's daily loss limit and what today's results left of it (never below 0), in the display currency. */
export type TradingRiskView = { limitMinor: number; leftMinor: number };

export type TradingDay = {
  date: string;
  netMinor: number;
  results: number;
  /** The most to lose that day by the plan, in USD cents. */
  lossLimitMinor: number | null;
  /** At or past that limit. */
  overLimit: boolean;
};

/** A day that stands out: the best or the worst one. */
export type TradingDayMark = { date: string; netMinor: number };

export type TradingSummary = {
  netMinor: number;
  feesMinor: number;
  /** Days with a result; a flat one is neither green nor red. */
  days: number;
  greenDays: number;
  redDays: number;
  results: number;
  wins: number;
  losses: number;
  /** wins / (wins + losses), 0 to 1; null with neither. */
  winRate: number | null;
  /** Won per 1 lost; null without a loss. */
  profitFactor: number | null;
  averageWinMinor: number | null;
  /** Negative. */
  averageLossMinor: number | null;
  /** The best green day and the worst red one; null when there is none. */
  bestDay: TradingDayMark | null;
  worstDay: TradingDayMark | null;
};

/** One row of the calendar: its Monday (which may be in the month before) and the total of the month's own days in it. */
export type TradingWeek = { start: string; netMinor: number; days: number };

export type TradingMonthView = {
  month: string;
  currency: DisplayCurrency;
  summary: TradingSummary;
  /** Net / the plan's capital; null without one. */
  returnRate: number | null;
  /** The plan's month target in the display currency, and net / target (it may be below 0 or pass 1). */
  target: { minor: number; reached: number } | null;
  /** The days with results, oldest first. */
  days: TradingDay[];
  /** Every row of the calendar. */
  weeks: TradingWeek[];
  /** Oldest day first, each day's in the order they were added. */
  trades: TradeView[];
  notes: { date: string; body: string }[];
  plan: TradingPlanView;
  balance: TradingBalanceView;
  /** As of today, like the balance; null without a limit. */
  risk: TradingRiskView | null;
  /** The coins traded most, for the form. */
  coins: string[];
};

/** A position kept from the calculator, as it was typed; the page works its figures out again. */
export type SetupView = { id: string; createdAt: string; inputs: CalculatorInputs; costs: CalculatorCosts };

export type TradingSlice = { netMinor: number; results: number; winRate: number | null };

export type TradingStatsView = {
  kind: TradingStatsKind;
  /** The month or year; null for all time. */
  period: string | null;
  currency: DisplayCurrency;
  summary: TradingSummary;
  /** The month or year before; null for all time or when it had no results. */
  previousNetMinor: number | null;
  /** The running total at the end of each trading day, from 0 at the start of the period. */
  curve: { date: string; totalMinor: number }[];
  /** The largest fall from an earlier high, as a positive number. */
  biggestDropMinor: number;
  /** The longest runs of green and of red trading days. */
  greenRun: number;
  redRun: number;
  overLimitDays: number;
  /** Each month of the year, or from the first result to today for all time; empty for a month. */
  months: { month: string; netMinor: number; days: number }[];
  /** ISO weekdays (1 Monday … 7 Sunday) with a trading day. */
  weekdays: { weekday: number; netMinor: number; days: number; greenDays: number }[];
  /** Best first. */
  coins: ({ symbol: string } & TradingSlice)[];
  sides: ({ side: TradeSide } & TradingSlice)[];
};

/** The planned position on a chart's screenshot; a price that is not in the picture is null, never a guess. */
export type ScreenshotView = {
  side: TradeSide | null;
  /** Plain decimals, '49130.5'. */
  entry: string | null;
  stop: string | null;
  /** The nearest to the entry first. */
  targets: string[];
};

/** Something that works or costs money, with the results it comes from. */
export type TradingReviewPoint = {
  title: string;
  detail: string;
  /** Why it likely happens. */
  reason: string;
  /** What its results came to. */
  netMinor: number;
  /** Each result's `netMinor` is in USD cents. */
  trades: Pick<TradeView, 'id' | 'date' | 'symbol' | 'side' | 'netMinor'>[];
};

export type TradingReviewView = {
  kind: PeriodKind;
  period: string;
  currency: DisplayCurrency;
  summary: TradingSummary;
  /** The last one made; null when the period has none. */
  review: {
    createdAt: string;
    /** The results, the notes or the language changed since. */
    outdated: boolean;
    /** How many results the assistant read, the latest ones of the period. */
    results: number;
    headline: string;
    working: TradingReviewPoint[];
    losing: TradingReviewPoint[];
    rules: string[];
  } | null;
};
