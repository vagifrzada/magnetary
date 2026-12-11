import type { NetworthPoint } from './types';

export const MONEY_TILES = { netWorth: 'money-net-worth' } as const;

export type NetWorthTile = {
  totalMinor: number;
  banksMinor: number;
  cryptoMinor: number;
  /** The live total minus the latest snapshot of last month, valued at its own date; null without a snapshot. */
  changeMonthMinor: number | null;
  /** The change as a fraction of that snapshot (0.031 is 3.1 %); null without a snapshot or when it was 0 or less. */
  changeMonthPct: number | null;
  /** The last 30 days, oldest first, ending with today's live total. */
  line: NetworthPoint[];
};
