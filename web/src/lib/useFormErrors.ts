import { useState } from 'react';
import { describeSaveError, type KnownErrors } from './sheetErrors';

/** The part of a mutation this needs, so any `useMutation` result fits. */
type Save = { isError: boolean; error: unknown; reset: () => void };

/**
 * The messages of a sheet's form: what the form check found plus what the server said about the
 * last save. Typing in a field clears its message and the old failure, so nothing stale lingers.
 */
export function useFormErrors(save: Save, shownFields: readonly string[], known?: KnownErrors) {
  const [found, setFound] = useState<Record<string, string>>({});
  const failure = save.isError ? describeSaveError(save.error, shownFields, known) : null;

  return {
    /** The message to show next to a field, or null. */
    fieldError: (field: string): string | null => found[field] ?? failure?.fields[field] ?? null,
    /** The line for under the main button, or null. */
    general: failure?.general ?? null,
    /** Shows what the form check found and says whether the form is clean. */
    check(messages: Record<string, string>): boolean {
      setFound(messages);
      return Object.keys(messages).length === 0;
    },
    /** The person edited this field. */
    changed(field: string): void {
      setFound(({ [field]: _gone, ...rest }) => rest);
      // Resetting a running save would detach it: its toast and the sheet closing would never come.
      if (save.isError) save.reset();
    },
  };
}
