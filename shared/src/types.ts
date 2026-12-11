import type { Chain, TokenMode, WalletFamily } from './crypto';
import type { DisplayCurrency } from './money';
import type { ChecklistItem, LimitView } from './modules/expenses/types';

export const SYNC_STATUSES = ['queued', 'syncing', 'ok', 'error'] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

// Response views. Amounts are integer minor units.

export type ComingUpItem = ChecklistItem & { overdue: boolean };

export type BoardView = {
  today: string;
  month: string;
  currency: DisplayCurrency;
  netWorth: {
    totalMinor: number;
    banksMinor: number;
    cryptoMinor: number;
    /** Current total minus the snapshot on the last day of the previous month, or null without that snapshot. */
    changeMonthMinor: number | null;
  };
  limits: LimitView[];
  leftToSpendMinor: number;
  comingUp: ComingUpItem[];
  bills: { paid: number; total: number };
};

// Crypto wallets. Money fields are integer minor units in the requested display currency.

export type WalletChainView = {
  chain: Chain;
  status: SyncStatus;
  error: string | null;
  lastSyncedAt: string | null;
  historyDone: boolean;
  transfers: number;
};

export type RoiView = {
  inMinor: number;
  netInMinor: number;
  roiMinor: number;
  /** A fraction (0.125 is 12.5 %), or null when nothing came in. */
  roiPct: number | null;
};

export type WalletView = {
  id: string;
  label: string;
  family: WalletFamily;
  address: string;
  archived: boolean;
  chains: WalletChainView[];
  valueMinor: number;
  roi: RoiView;
  hiddenCount: number;
};

export type TokenView = {
  chain: Chain;
  token: string;
  symbol: string;
  name: string;
  amount: string;
  priceUsd: number | null;
  valueMinor: number | null;
  mode: TokenMode;
  visible: boolean;
};

export type WalletDetailView = { wallet: WalletView; tokens: TokenView[] };
