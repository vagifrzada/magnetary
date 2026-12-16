import { fromMinor, toMinor } from '@magnetary/shared';
import { tr } from '../../lib/i18n';
import { messages } from './messages';

/** What a goal's number field says when the target is zero, and when a unit or a progress has no target. */
export const zeroTargetError = () => tr(messages).zeroTarget;
export const targetFirstError = () => tr(messages).targetFirst;

type Refusal = 'empty' | 'negative' | 'too_large' | 'invalid';
export type GoalNumberRead = { ok: true; value: string } | { ok: false; reason: Refusal };

/**
 * Text typed into a target or so-far field → a decimal string like '2500.00'. Spaces are dropped and a decimal comma
 * reads as a point, so '1 240,5' is 1240.50. A comma is never a thousands mark here: '2,500' is not a number.
 */
export function readGoalNumber(raw: string): GoalNumberRead {
  const compact = raw.replace(/\s/g, '');
  if (compact === '') return { ok: false, reason: 'empty' };
  if (/^[-−]/.test(compact)) return { ok: false, reason: 'negative' };
  const text = compact.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { ok: false, reason: 'invalid' };
  if (text.split('.')[0]!.replace(/^0+/, '').length > 9) return { ok: false, reason: 'too_large' };
  return { ok: true, value: fromMinor(toMinor(text)) };
}

/** A stored number as a field's starting text: no thousands commas, and no '.00' on a whole number. */
export function goalNumberInput(value: string): string {
  return value.replace(/\.00$/, '');
}

/** What a field says about text that is no number; an empty field asks for a number like any other bad text. */
export function goalNumberError(reason: Refusal): string {
  const t = tr(messages);
  const key = reason === 'empty' ? 'invalid' : reason === 'too_large' ? 'tooLarge' : reason;
  return t[key];
}
