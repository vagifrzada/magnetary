import { fromMinor, parseMoneyInput, toMinor, type DisplayCurrency } from '@magnetary/shared';
import { compactAmount } from '../../lib/chart';

const signOf = (minor: number) => (minor > 0 ? '+' : minor < 0 ? '−' : '');

/** A signed amount short enough for a calendar cell: '+$42.15', '−$840', '+$12.4k', '+840 ₼'. */
export function cellAmount(minor: number, currency: DisplayCurrency): string {
  const size = Math.abs(minor);
  let figure = compactAmount(size);
  if (size < 100_00 && size % 100 !== 0) figure = fromMinor(size);
  else if (size < 10_000_00) figure = Math.round(size / 100).toLocaleString('en-US');
  return `${signOf(minor)}${currency === 'USD' ? `$${figure}` : `${figure} ₼`}`;
}

/** The same without its currency, for a phone's narrow cells: '+840', '−1.2k'. */
export const tinyAmount = (minor: number) => `${signOf(minor)}${compactAmount(Math.abs(minor))}`;

/** The color of a signed amount on white: a loss is pomegranate, a profit teal. */
export const amountTone = (minor: number) => (minor < 0 ? 'text-pomegranate' : minor > 0 ? 'text-teal' : 'text-ink');

/** 0.625 → '63%'; '–' for nothing to measure. */
export const share = (fraction: number | null) => (fraction === null ? '–' : `${Math.round(fraction * 100)}%`);

const GREEN = ['bg-mint/40', 'bg-mint/70', 'bg-mint'] as const;
const RED = ['bg-blush/40', 'bg-blush/70', 'bg-blush'] as const;

/** A day's fill: green or red, stronger the closer it is to the month's largest day (`largest`, its size). */
export function dayFill(netMinor: number, largest: number): string {
  if (netMinor === 0) return 'bg-ink/6';
  const level = Math.min(2, Math.ceil((3 * Math.abs(netMinor)) / Math.max(1, largest)) - 1);
  return (netMinor > 0 ? GREEN : RED)[level]!;
}

/** Text typed into a USD field → '12.50' (zero is fine), or null when it is no amount the server takes. */
export function readUsd(raw: string): string | null {
  // Checked before parsing, which throws on more digits than a number holds.
  if (raw.replace(/\D/g, '').length > 11) return null;
  const parsed = parseMoneyInput(raw);
  return parsed !== null && /^\d{1,9}\./.test(parsed) ? parsed : null;
}

/** Cents as a field shows them: '12.50', and '12' for a round amount. */
export const usdInput = (minor: number) => fromMinor(minor).replace(/\.00$/, '');

/** A typed percent in hundredths, '10' → 1000, or null when it is not above 0 and up to 100. */
export function readPercent(raw: string): number | null {
  const parsed = readUsd(raw.replace('%', ''));
  const hundredths = parsed === null ? 0 : toMinor(parsed);
  return hundredths > 0 && hundredths <= 100_00 ? hundredths : null;
}

/** Hundredths of a percent as a field shows them: 1000 → '10', 1250 → '12.5'. */
export const percentInput = (hundredths: number) => String(hundredths / 100);
