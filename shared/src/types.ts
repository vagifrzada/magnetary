import type { Chain, TokenMode, WalletFamily } from './crypto';
import type { Currency, DisplayCurrency, LimitState } from './money';

export const SYNC_STATUSES = ['queued', 'syncing', 'ok', 'error'] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

export const BILL_CADENCES = ['monthly', 'yearly'] as const;
export type BillCadence = (typeof BILL_CADENCES)[number];

// Response views. Amounts are integer minor units.

export type DayItemView = {
  id: string;
  text: string;
  done: boolean;
  /** The date the item was created for when it is carried over from an earlier day. */
  carriedFrom: string | null;
};

export type DayView = {
  date: string;
  items: DayItemView[];
  note: string;
};

export type BillView = {
  id: string;
  name: string;
  amountMinor: number;
  currency: Currency;
  categoryId: string;
  accountId: string | null;
  cadence: BillCadence;
  dueDay: number;
  dueMonth: number | null;
  active: boolean;
};

export type ChecklistItem = {
  billId: string;
  name: string;
  amountMinor: number;
  currency: Currency;
  categoryId: string;
  accountId: string | null;
  dueDate: string;
  paid: {
    transactionId: string;
    accountId: string;
    amountMinor: number;
    currency: Currency;
    date: string;
  } | null;
};

export type LimitView = {
  categoryId: string;
  name: string;
  limitMinor: number;
  currency: DisplayCurrency;
  spentMinor: number;
  unpaidBillsMinor: number;
  /** limit − spent − unpaid bills; may be negative. */
  remainingMinor: number;
  /** spent / limit */
  ratio: number;
  state: LimitState;
};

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

export type SpendingView = {
  months: string[];
  categories: { categoryId: string; name: string; totals: number[] }[];
  totals: number[];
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
