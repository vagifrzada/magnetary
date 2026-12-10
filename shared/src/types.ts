import type { Chain, TokenMode, WalletFamily } from './crypto';
import type { Currency, DisplayCurrency, LimitState } from './money';

// The pgEnums in server/src/db/schema.ts are built from these tuples, so they are the single source.
export const CATEGORY_KINDS = ['expense', 'income', 'system'] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];

export const ACCOUNT_TYPES = ['bank', 'cash', 'wallet'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
// The types a person can create by hand; a wallet account is made by adding a wallet.
export const MANUAL_ACCOUNT_TYPES = ['bank', 'cash'] as const;

export const SYNC_STATUSES = ['queued', 'syncing', 'ok', 'error'] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

export const TX_KINDS = ['expense', 'income', 'transfer', 'correction', 'from_crypto', 'to_crypto'] as const;
export type TxKind = (typeof TX_KINDS)[number];

export const BILL_CADENCES = ['monthly', 'yearly'] as const;
export type BillCadence = (typeof BILL_CADENCES)[number];

// Response views. Amounts are integer minor units.

export type AccountView = {
  id: string;
  name: string;
  type: AccountType;
  currency: Currency;
  balanceMinor: number;
  archived: boolean;
  /** The balance converted at today's rate; present only when `?currency=` is given. */
  displayMinor?: number;
};

export type CategoryView = {
  id: string;
  name: string;
  kind: CategoryKind;
  limitMinor: number | null;
  limitCurrency: DisplayCurrency | null;
  position: number;
  archived: boolean;
};

export type TransactionView = {
  id: string;
  accountId: string;
  kind: TxKind;
  /** Signed, relative to the account: expense, to_crypto and transfer-out are negative. */
  amountMinor: number;
  /** The account's currency. */
  currency: Currency;
  originalAmountMinor: number | null;
  originalCurrency: Currency | null;
  categoryId: string | null;
  date: string;
  note: string;
  transferGroupId: string | null;
  billId: string | null;
  billMonth: string | null;
  /** Converted at the row's date; present only when `?currency=` is given. */
  displayMinor?: number;
};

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

export type NetworthPoint = {
  date: string;
  totalMinor: number;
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
