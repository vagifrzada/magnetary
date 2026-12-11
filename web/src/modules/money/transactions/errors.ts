import type { KnownErrors } from '../../../lib/sheetErrors';

/** What the server can refuse a new expense or income for, in plain words. */
export const CREATE_ERRORS: KnownErrors = {
  account_archived: { message: 'This account is archived.' },
  not_found: { message: 'That account doesn’t exist anymore. Pick another.' },
  unknown_category: { message: 'That category isn’t available. Pick another.' },
  category_kind_mismatch: { message: 'That category isn’t available. Pick another.' },
  id_conflict: {
    message: 'An earlier try may have been saved. Check Transactions, then save again.',
  },
};

/** What the server can refuse a change to a transaction for. */
export const EDIT_ERRORS: KnownErrors = {
  account_archived: { message: 'This account is archived.' },
  not_found: { message: 'This transaction no longer exists.' },
  edit_transfer: { message: 'Transfers can’t be edited. Delete it and add a new one.' },
  unknown_category: { message: 'That category isn’t available. Pick another.' },
  category_kind_mismatch: { message: 'That category isn’t available. Pick another.' },
};
