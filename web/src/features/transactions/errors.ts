import { ApiError } from '../../lib/api';

/** What to tell the owner after a failed save: one sentence under the button, or messages next to fields. */
export type SaveFailure = {
  message: string | null;
  /** Server messages by the name of the field they are about (`amount`, `note`, `originalAmount`...). */
  fields: Record<string, string>;
};

const OFFLINE = "You're offline. Try again when you're back online.";
const FALLBACK = "Couldn't save. Try again.";

/** The plain-language reading of a failed create (`editing: false`) or patch (`editing: true`). */
export function describeSaveFailure(error: unknown, editing: boolean): SaveFailure {
  const say = (message: string): SaveFailure => ({ message, fields: {} });
  if (!(error instanceof ApiError)) return say(FALLBACK);
  if (error.status === 0) return say(OFFLINE);

  switch (error.code) {
    case 'rates_missing':
      return say("Exchange rates aren't loaded yet. Try again in a minute.");
    case 'account_archived':
      return say('This account is archived.');
    case 'not_found':
      return say(
        editing
          ? 'This transaction no longer exists.'
          : "That account doesn't exist anymore. Pick another.",
      );
    case 'edit_transfer':
      return say("Transfers can't be edited. Delete it and add a new one.");
    case 'unknown_category':
    case 'category_kind_mismatch':
      return say("That category isn't available. Pick another.");
    case 'id_conflict':
      return say('An earlier try may have been saved. Check Transactions, then save again.');
    case 'validation': {
      const fields = fieldIssues(error.issues);
      return Object.keys(fields).length > 0 ? { message: null, fields } : say(FALLBACK);
    }
    default:
      return say(FALLBACK);
  }
}

function fieldIssues(issues: unknown): Record<string, string> {
  const fields: Record<string, string> = {};
  if (!Array.isArray(issues)) return fields;
  for (const issue of issues) {
    const field: unknown = issue?.path?.[0];
    const message: unknown = issue?.message;
    if (typeof field === 'string' && typeof message === 'string' && !(field in fields)) {
      fields[field] = message;
    }
  }
  return fields;
}

export function describeDeleteFailure(error: unknown): string {
  return error instanceof ApiError && error.status === 0 ? OFFLINE : "Couldn't delete. Try again.";
}
