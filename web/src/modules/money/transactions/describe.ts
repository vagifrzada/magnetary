import type { AccountView, CategoryView, TransactionView, TxKind, WalletView } from '@magnetary/shared';
import { walletLabel } from '../../crypto/public';

/** What a kind is called in a button or a toast: "Delete expense", "Crypto move deleted". */
export const KIND_NOUN: Record<TxKind, string> = {
  expense: 'expense',
  income: 'income',
  transfer: 'transfer',
  correction: 'correction',
  from_crypto: 'crypto move',
  to_crypto: 'crypto move',
};

/** What the filter on the page calls a kind. */
export const KIND_OPTIONS: { kind: TxKind; label: string }[] = [
  { kind: 'expense', label: 'Expense' },
  { kind: 'income', label: 'Income' },
  { kind: 'transfer', label: 'Transfer' },
  { kind: 'correction', label: 'Balance correction' },
  { kind: 'from_crypto', label: 'From crypto' },
  { kind: 'to_crypto', label: 'To crypto' },
];

/** The emoji at the start of a row, so its kind shows at a glance: a bill payment gets its own. */
export function transactionEmoji(transaction: TransactionView): string {
  if (transaction.kind === 'expense') return transaction.billId !== null ? '🧾' : '💸';
  return TRANSACTION_EMOJI[transaction.kind];
}

const TRANSACTION_EMOJI: Record<Exclude<TxKind, 'expense'>, string> = {
  income: '💰',
  transfer: '🔁',
  correction: '⚖️',
  from_crypto: '🪙',
  to_crypto: '🪙',
};

/** Only expenses and income can be changed. Transfers are two linked rows, and the rest are bookkeeping. */
export function isEditable(transaction: TransactionView): boolean {
  return transaction.kind === 'expense' || transaction.kind === 'income';
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A wallet as the account its income was filed into: a wallet's id is its account's id. */
export function walletAsAccount(wallet: WalletView): AccountView {
  return {
    id: wallet.id,
    name: walletLabel(wallet),
    type: 'wallet',
    currency: 'USD',
    balanceMinor: wallet.valueMinor,
    archived: wallet.archived,
  };
}

export type Lookups = {
  accounts: AccountView[];
  categories: CategoryView[];
  /** The rows on screen, where a transfer's other side is looked for. */
  rows: TransactionView[];
};

/** The headline of a row: the category, or a plain description for rows that have none. */
export function transactionLabel(transaction: TransactionView, lookups: Lookups): string {
  switch (transaction.kind) {
    case 'transfer': {
      const other = lookups.rows.find(
        (row) =>
          row.transferGroupId !== null &&
          row.transferGroupId === transaction.transferGroupId &&
          row.id !== transaction.id,
      );
      const otherName = lookups.accounts.find((account) => account.id === other?.accountId)?.name;
      const outgoing = transaction.amountMinor < 0;
      if (otherName) return outgoing ? `Transfer to ${otherName}` : `Transfer from ${otherName}`;
      return outgoing ? 'Transfer out' : 'Transfer in';
    }
    case 'correction':
      return 'Balance correction';
    case 'from_crypto':
      return 'From crypto';
    case 'to_crypto':
      return 'To crypto';
    default:
      return (
        lookups.categories.find((category) => category.id === transaction.categoryId)?.name ??
        capitalize(KIND_NOUN[transaction.kind])
      );
  }
}
