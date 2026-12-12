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
