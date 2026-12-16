import { ApiError } from './api';
import { appLocale, tr } from './i18n';
import { messages } from './messages';

/** The lines a failed save or load shows, in the language in effect. Read them when the failure happens. */
export const offlineError = (): string => tr(messages).offline;
export const ratesMissingError = (): string => tr(messages).ratesMissing;


/** A server validation message in the language in effect: English as it comes, Azerbaijani from the known ones. */
export function issueText(message: string): string {
  if (appLocale() === 'en') return message;
  const t = tr(messages);
  const address = /^Enter a valid (.+) address\.$/.exec(message);
  if (address) return t.addressIssue(address[1]!);
  return t.issues[message] ?? t.invalidValue;
}

/** What to say for a server error code that a sheet knows about; `field` puts it next to that field. */
export type KnownErrors = Record<string, { message: string; field?: string }>;

export type SaveFailure = {
  /** Messages to show next to their fields, keyed by the field names the sheet passed in. */
  fields: Record<string, string>;
  /** A line for under the primary button, or null when the fields say it all. */
  general: string | null;
};

/** The first message per field of a 400 `validation` answer, keyed by the first segment of each issue's path. */
export function fieldIssues(error: unknown): Record<string, string> {
  const fields: Record<string, string> = {};
  if (!(error instanceof ApiError) || error.code !== 'validation' || !Array.isArray(error.issues)) {
    return fields;
  }
  for (const issue of error.issues as unknown[]) {
    if (typeof issue !== 'object' || issue === null) continue;
    const { path, message } = issue as { path?: unknown; message?: unknown };
    if (!Array.isArray(path) || path.length === 0 || typeof message !== 'string') continue;
    const field = String(path[0]);
    if (!(field in fields)) fields[field] = issueText(message);
  }
  return fields;
}

/**
 * Turns a failed save into plain messages: server field issues next to the fields the sheet shows,
 * known codes in their own words, and the shared offline, missing-rates and generic lines for the rest.
 */
export function describeSaveError(
  error: unknown,
  shownFields: readonly string[],
  known: KnownErrors = {},
): SaveFailure {
  const fields: Record<string, string> = {};
  for (const [field, message] of Object.entries(fieldIssues(error))) {
    if (shownFields.includes(field)) fields[field] = message;
  }
  if (Object.keys(fields).length > 0) return { fields, general: null };

  if (error instanceof ApiError) {
    const match = known[error.code];
    if (match) {
      if (match.field !== undefined && shownFields.includes(match.field)) {
        return { fields: { [match.field]: match.message }, general: null };
      }
      return { fields: {}, general: match.message };
    }
    if (error.status === 0) return { fields: {}, general: offlineError() };
    if (error.code === 'rates_missing') return { fields: {}, general: ratesMissingError() };
  }
  return { fields: {}, general: tr(messages).saveFailed };
}

/** The line under a sheet's Delete button after a failed delete. */
export function describeDeleteError(error: unknown): string {
  return error instanceof ApiError && error.status === 0 ? offlineError() : tr(messages).deleteFailed;
}
