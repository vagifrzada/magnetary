import { tr } from '../../../lib/i18n';
import type { KnownErrors } from '../../../lib/sheetErrors';
import { messages } from './messages';

/** What the server can refuse a new expense or income for, in plain words. */
export function createErrors(): KnownErrors {
  const t = tr(messages);
  return {
    account_archived: { message: t.accountArchived },
    not_found: { message: t.accountGone },
    unknown_category: { message: t.categoryUnavailable },
    category_kind_mismatch: { message: t.categoryUnavailable },
    id_conflict: { message: t.idConflict },
  };
}

/** What the server can refuse a change to a transaction for. */
export function editErrors(): KnownErrors {
  const t = tr(messages);
  return {
    account_archived: { message: t.accountArchived },
    not_found: { message: t.transactionGone },
    edit_transfer: { message: t.editTransfer },
    unknown_category: { message: t.categoryUnavailable },
    category_kind_mismatch: { message: t.categoryUnavailable },
  };
}
