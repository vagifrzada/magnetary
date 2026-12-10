/** A raw integer token amount as a plain decimal string: no trailing zeros, no exponent. */
export function rawToDecimal(amountRaw: string, decimals: number): string {
  const digits = BigInt(amountRaw)
    .toString()
    .padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals).replace(/0+$/, '');
  return fraction === '' ? whole : `${whole}.${fraction}`;
}

const DECIMAL = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/;

/** A positive price as `mantissa × 10^exponent`, read from its 15-digit decimal string so no float math is involved. */
function parsePrice(priceUsd: number): { mantissa: bigint; exponent: number } {
  const match = DECIMAL.exec(priceUsd.toPrecision(15));
  if (!match) throw new Error(`Not a usable price: ${priceUsd}`);
  const [, whole, fraction = '', exponent = '0'] = match;
  return { mantissa: BigInt(whole! + fraction), exponent: Number(exponent) - fraction.length };
}

/** The USD value of a raw token amount in cents, exact, rounded half away from zero. */
export function usdMinorOf(amountRaw: string, decimals: number, priceUsd: number): number {
  const { mantissa, exponent } = parsePrice(priceUsd);
  // value in cents = amount × mantissa × 10^exponent × 100 / 10^decimals
  const numerator = BigInt(amountRaw) * mantissa * 100n;
  const scale = decimals - exponent;
  if (scale <= 0) return Number(numerator * 10n ** BigInt(-scale));
  const divisor = 10n ** BigInt(scale);
  const cents = numerator / divisor;
  return Number((numerator % divisor) * 2n >= divisor ? cents + 1n : cents);
}
