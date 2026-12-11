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

/**
 * The USD value of a raw token amount in cents, exact, rounded half away from zero. A value above
 * `Number.MAX_SAFE_INTEGER` cents is not a believable price, and the `bigint` columns could not hold it, so it is null:
 * the caller treats the token as unpriced.
 */
export function usdMinorOf(amountRaw: string, decimals: number, priceUsd: number): number | null {
  const { mantissa, exponent } = parsePrice(priceUsd);
  // value in cents = amount × mantissa × 10^exponent × 100 / 10^decimals
  const numerator = BigInt(amountRaw) * mantissa * 100n;
  const scale = decimals - exponent;
  let cents: bigint;
  if (scale <= 0) {
    cents = numerator * 10n ** BigInt(-scale);
  } else {
    const divisor = 10n ** BigInt(scale);
    cents = numerator / divisor;
    if ((numerator % divisor) * 2n >= divisor) cents += 1n;
  }
  return cents > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(cents);
}
