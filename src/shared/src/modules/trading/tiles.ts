import type { TradingDayMark } from './types';

export const TRADING_TILES = { month: 'trading-month' } as const;

/** This month's trading, in the display currency. */
export type TradingMonthTile = {
  /** What the trading account holds now; null until the balance or the plan's capital is set. */
  balanceMinor: number | null;
  month: string;
  netMinor: number;
  /** Null while today has no result. */
  todayMinor: number | null;
  greenDays: number;
  redDays: number;
  targetMinor: number | null;
  /** The days with results, oldest first. */
  days: TradingDayMark[];
};
