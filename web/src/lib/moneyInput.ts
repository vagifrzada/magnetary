import { parseMoneyInput } from '@magnetary/shared';
import { tr } from './i18n';
import { messages } from './messages';

/** What an amount field says when its text is no amount, in the language in effect. */
export const amountMessage = (): string => tr(messages).amountMessage;


/** Whatever `parseMoneyInput` makes of the text, with an amount too large to store counted as invalid. */
function parseUnsigned(raw: string): string | null {
  try {
    return parseMoneyInput(raw);
  } catch {
    return null;
  }
}

/** Text typed into an amount field → a positive amount like '12.50' (comma decimals work), or null. */
export function parseAmountInput(raw: string): string | null {
  const parsed = parseUnsigned(raw);
  return parsed !== null && /[1-9]/.test(parsed) ? parsed : null;
}

/** Like `parseAmountInput`, but zero and negatives are fine: '-50' and '−50,5' (a typed minus sign) work. */
export function parseSignedAmountInput(raw: string): string | null {
  const compact = raw.replace(/\s/g, '');
  const negative = /^[-−]/.test(compact);
  const parsed = parseUnsigned(negative ? compact.slice(1) : compact);
  if (parsed === null) return null;
  return negative && /[1-9]/.test(parsed) ? `-${parsed}` : parsed;
}
