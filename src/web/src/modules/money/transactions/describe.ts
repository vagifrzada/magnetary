import type { AccountView, CategoryView, TransactionView, TxKind, WalletView } from '@magnetary/shared';
import { tr } from '../../../lib/i18n';
import { walletLabel } from '../../crypto/public';
import { messages } from './messages';

/** What the filter on the page calls a kind. */
export function kindOptions(): { kind: TxKind; label: string }[] {
  const t = tr(messages);
  return [
    { kind: 'expense', label: t.filterExpense },
    { kind: 'income', label: t.filterIncome },
    { kind: 'transfer', label: t.filterTransfer },
    { kind: 'correction', label: t.filterCorrection },
    { kind: 'from_crypto', label: t.filterFromCrypto },
    { kind: 'to_crypto', label: t.filterToCrypto },
  ];
}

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
  const t = tr(messages);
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
      if (otherName) return outgoing ? t.transferTo(otherName) : t.transferFrom(otherName);
      return outgoing ? t.transferOut : t.transferIn;
    }
    case 'correction':
      return t.filterCorrection;
    case 'from_crypto':
      return t.filterFromCrypto;
    case 'to_crypto':
      return t.filterToCrypto;
    default:
      return (
        lookups.categories.find((category) => category.id === transaction.categoryId)?.name ??
        t.kinds[transaction.kind].title
      );
  }
}
