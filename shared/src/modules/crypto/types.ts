import type { Chain, TokenMode, WalletFamily } from './crypto';

export const SYNC_STATUSES = ['queued', 'syncing', 'ok', 'error'] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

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

/**
 * Every wallet, and the active ones' total: their summed USD converted once, as on Home, so the two agree to the cent
 * where adding each wallet's converted value could be off by one.
 */
export type WalletsView = { wallets: WalletView[]; totalMinor: number };
