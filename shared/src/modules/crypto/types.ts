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
  /** The token's icon from the provider (an https address), when it has one. */
  logo?: string;
};

export type WalletDetailView = { wallet: WalletView; tokens: TokenView[] };

/**
 * Every wallet, and the active ones' total: their summed USD converted once, as on Home, so the two agree to the cent
 * where adding each wallet's converted value could be off by one.
 */
export type WalletsView = { wallets: WalletView[]; totalMinor: number };

/** One token's result in a wallet, from its priced transfers; money in the display currency at today's rate. */
export type TokenResultView = {
  chain: Chain;
  token: string;
  symbol: string;
  /** What the wallet holds now as a decimal string, '0' once it has all gone. */
  amount: string;
  /** The average USD price it came in at, over the priced transfers in; null when none was priced. */
  avgInUsd: number | null;
  inMinor: number;
  outMinor: number;
  /** What it is worth now; 0 once it has all gone. */
  valueMinor: number;
  /** `valueMinor` less what came in plus what went out. */
  gainMinor: number;
  /** A fraction of `inMinor`, or null when nothing priced came in. */
  gainPct: number | null;
  logo?: string;
};

/** The wallet at the end of a day: what it was worth then and what had been put in, less what was taken out, by then. */
export type WorthPointView = { day: string; worthMinor: number; netInMinor: number };

/** What came into and went out of the wallet in a month (YYYY-MM), at each transfer's price then. */
export type MonthFlowView = { month: string; inMinor: number; outMinor: number };

export type ActivityView = {
  chain: Chain;
  txId: string;
  at: string;
  direction: 'in' | 'out';
  symbol: string;
  amount: string;
  /** What it was worth when it moved; null when no price was found. */
  thenMinor: number | null;
  /** The same amount at today's price; null when the wallet has no price for the token now. */
  nowMinor: number | null;
};

export type WalletInsightsView = {
  tokens: TokenResultView[];
  /** Oldest first, ending today with the wallet's value; empty before the first transfer. */
  worth: WorthPointView[];
  /** True when some day had no market price for a token and used the price at its nearest transfer instead. */
  worthEstimated: boolean;
  /** The last twelve months, oldest first, this month last. */
  months: MonthFlowView[];
  /** The latest transfers, newest first, at most 100. */
  activity: ActivityView[];
  /** How many transfers there are in all. */
  transfers: number;
};
