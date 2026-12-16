import type { AccountView } from '@magnetary/shared';
import { ApiError } from '../../../lib/api';
import { tr } from '../../../lib/i18n';
import { offlineError } from '../../../lib/sheetErrors';
import { messages } from './messages';

/** What an account's kind is called on its card and page. */
export function typeLabel(type: AccountView['type']): string {
  const t = tr(messages);
  return { bank: t.typeBank, cash: t.typeCash, wallet: t.typeWallet }[type];
}

/** Why an archive or unarchive failed, in words for the account's card or page. */
export function archiveError(error: unknown, verb: 'archive' | 'unarchive'): string {
  const t = tr(messages);
  if (error instanceof ApiError) {
    if (error.code === 'balance_not_zero') return t.setBalanceFirst;
    if (error.status === 0) return offlineError();
  }
  return verb === 'archive' ? t.archiveFailed : t.unarchiveFailed;
}
