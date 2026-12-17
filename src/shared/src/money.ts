export const CURRENCIES = ['AZN', 'USD', 'EUR', 'GEL', 'TRY', 'RUB', 'GBP'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const DISPLAY_CURRENCIES = ['USD', 'AZN'] as const;
export type DisplayCurrency = (typeof DISPLAY_CURRENCIES)[number];

export type LimitState = 'ok' | 'warn' | 'over';

const DECIMAL = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

/** '12.5' → 1250. Splits the string instead of using floats; throws on anything but up to 2 decimals. */
export function toMinor(major: string): number {
  const match = DECIMAL.exec(major);
  if (!match) throw new Error(`Not a money amount: '${major}'`);
  const [, sign, whole, fraction = ''] = match;
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(minor)) throw new Error(`Money amount too large: '${major}'`);
  return sign && minor !== 0 ? -minor : minor;
}

/** -1250 → '-12.50' */
export function fromMinor(minor: number): string {
  if (!Number.isSafeInteger(minor)) throw new Error(`Not an integer amount of minor units: ${minor}`);
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, '0');
  return `${minor < 0 ? '-' : ''}${whole}.${cents}`;
}

export function roundHalfAwayFromZero(x: number): number {
  const rounded = Math.sign(x) * Math.round(Math.abs(x));
  return rounded === 0 ? 0 : rounded;
}

/** $12,430.00 · -$7.50 · 900.00 ₼ · 12.00 EUR */
export function formatMoney(minor: number, currency: Currency): string {
  const [whole, cents] = fromMinor(Math.abs(minor)).split('.');
  const amount = `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${cents}`;
  const sign = minor < 0 ? '-' : '';
  if (currency === 'USD') return `${sign}$${amount}`;
  if (currency === 'AZN') return `${sign}${amount} ₼`;
  return `${sign}${amount} ${currency}`;
}

/** UI input → canonical unsigned amount ('12,50' → '12.50', ' 1 234,5 ' → '1234.50'), or null. */
export function parseMoneyInput(raw: string): string | null {
  const compact = raw.replace(/\s/g, '');
  if (!/^\d+([.,]\d{1,2})?$/.test(compact)) return null;
  return fromMinor(toMinor(compact.replace(',', '.')));
}

/** ok below 80% of the limit, warn from 80%, over from 100%. */
export function limitState(spentMinor: number, limitMinor: number): LimitState {
  if (limitMinor <= 0) return spentMinor > 0 ? 'over' : 'ok';
  if (spentMinor >= limitMinor) return 'over';
  if (spentMinor * 5 >= limitMinor * 4) return 'warn';
  return 'ok';
}
