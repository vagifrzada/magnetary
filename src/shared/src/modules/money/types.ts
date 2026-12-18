import type { Currency, DisplayCurrency } from '../../money';

// The pgEnums in server/src/modules/money/schema.ts are built from these tuples, so they are the single source.
export const CATEGORY_KINDS = ['expense', 'income', 'both', 'system'] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];

/** True when a category of this kind can be put on an expense or an income: its own kind, or `both`. */
export function categoryFits(kind: CategoryKind, rowKind: string): boolean {
  return (rowKind === 'expense' || rowKind === 'income') && (kind === rowKind || kind === 'both');
}

/** True when everything a category of kind `from` can hold may move to one of kind `to` (when it is deleted). */
export function categoryCovers(to: CategoryKind, from: CategoryKind): boolean {
  return to === from || to === 'both';
}

export const ACCOUNT_TYPES = ['bank', 'cash', 'wallet'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
// The types a person can create by hand; a wallet account is made by adding a wallet.
export const MANUAL_ACCOUNT_TYPES = ['bank', 'cash'] as const;

export const TX_KINDS = ['expense', 'income', 'transfer', 'correction', 'from_crypto', 'to_crypto'] as const;
export type TxKind = (typeof TX_KINDS)[number];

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

/** What still uses a category: its transactions and its bills (recurring ones and month rows together). */
export type CategoryUsage = { transactions: number; bills: number };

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
  /** More categories (expense and income only); the amount never counts in them. */
  extraCategoryIds: string[];
  /** The user's tags on the row (expense and income only). */
  tagIds: string[];
  date: string;
  note: string;
  transferGroupId: string | null;
  billId: string | null;
  billMonth: string | null;
  /** Converted at the row's date; present only when `?currency=` is given. */
  displayMinor?: number;
  /** A correction's account balance just before it was entered (in the account's currency); only on corrections in a list. */
  balanceBeforeMinor?: number;
};

/** One of the user's tags, with how many transactions carry it. */
export type TagView = {
  id: string;
  name: string;
  uses: number;
};

export type NetworthPoint = {
  date: string;
  totalMinor: number;
};
