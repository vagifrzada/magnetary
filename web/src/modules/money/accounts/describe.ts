import type { AccountView } from '@magnetary/shared';
import { ApiError } from '../../../lib/api';
import { OFFLINE_ERROR } from '../../../lib/sheetErrors';

export const TYPE_LABEL: Record<AccountView['type'], string> = {
  bank: 'Bank account',
  cash: 'Cash',
  wallet: 'Crypto wallet',
};

/** Why an archive or unarchive failed, in words for the account's card or page. */
export function archiveError(error: unknown, verb: 'archive' | 'unarchive'): string {
  if (error instanceof ApiError) {
    if (error.code === 'balance_not_zero') return 'Set the balance to 0 before archiving.';
    if (error.status === 0) return OFFLINE_ERROR;
  }
  return `Couldn’t ${verb}. Try again.`;
}
