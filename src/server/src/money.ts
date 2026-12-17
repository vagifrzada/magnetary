import { toMinor } from '@magnetary/shared';
import { HttpError } from './errors';

/** An amount as the API takes it ('1500.00') becomes minor units; one too large to store is a 400. */
export function amountToMinor(amount: string, field: string): number {
  try {
    return toMinor(amount);
  } catch {
    throw new HttpError(400, 'validation', [{ path: [field], message: 'That amount is too large.' }]);
  }
}

/** The same for an amount that may be missing (null or left out), which stays null. */
export function optionalAmountToMinor(amount: string | null | undefined, field: string): number | null {
  return amount == null ? null : amountToMinor(amount, field);
}
