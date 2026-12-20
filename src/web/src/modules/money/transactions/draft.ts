import type { Currency, DraftView } from '@magnetary/shared';

/** The quick add form's fields a draft can fill in. */
export type DraftFields = {
  accountId: string;
  amount: string;
  currency: Currency | '';
  paid: string;
  otherOpen: boolean;
  categoryId: string | null;
  extraCategoryIds: string[];
  tagIds: string[];
  date: string;
  note: string;
};

/**
 * Only the fields the assistant's draft fills in; every other field stays as the person left it, even one they changed
 * while the draft was on its way. An amount in a currency that isn't the account's goes into the other currency, and
 * the account's own amount is cleared for the person to type: a figure nobody said is never filled in.
 */
export function applyDraft(
  current: { accountId: string },
  draft: DraftView,
  destinations: { id: string; currency: Currency }[],
): Partial<DraftFields> {
  const patch: Partial<DraftFields> = {};
  if (draft.accountId && destinations.some((destination) => destination.id === draft.accountId)) {
    patch.accountId = draft.accountId;
  }
  const accountId = patch.accountId ?? current.accountId;
  const accountCurrency = destinations.find((destination) => destination.id === accountId)?.currency;
  if (draft.amount) {
    if (draft.currency && draft.currency !== accountCurrency) {
      patch.currency = draft.currency;
      patch.paid = draft.amount;
      patch.otherOpen = true;
      patch.amount = '';
    } else {
      patch.amount = draft.amount;
    }
  }
  if (draft.categoryId) {
    patch.categoryId = draft.categoryId;
    patch.extraCategoryIds = draft.extraCategoryIds;
  }
  if (draft.tagIds.length > 0) patch.tagIds = draft.tagIds;
  if (draft.date) patch.date = draft.date;
  if (draft.note) patch.note = draft.note;
  return patch;
}
