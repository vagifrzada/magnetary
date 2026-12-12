/** One stroke-dasharray slice per value: dash = value / total × circumference, offset = −(the dashes before it). */
export function donutSlices(values: readonly number[], circumference: number): { dash: number; offset: number }[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total === 0) return [];
  let before = 0;
  return values.map((value) => {
    const dash = (value / total) * circumference;
    const slice = { dash, offset: 0 - before };
    before += dash;
    return slice;
  });
}

/** `tenths` of a unit as text: '3', '2.9'. */
function fromTenths(tenths: number): string {
  return tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1);
}

/**
 * The major amount, no currency: whole under 1,000 ('840'); '2.9k', '3k' under a million; '1.2M' above. Rounded half
 * away from zero, '.0' dropped.
 */
export function compactAmount(minor: number): string {
  const whole = Math.round(minor / 100);
  if (whole < 1000) return String(whole);
  const thousands = Math.round(minor / 10_000);
  if (thousands < 10_000) return `${fromTenths(thousands)}k`;
  return `${fromTenths(Math.round(minor / 10_000_000))}M`;
}

/** A compact amount with its sign, for an axis that goes below zero: '−1.2k'. */
export function compactSigned(minor: number): string {
  return minor < 0 ? `−${compactAmount(-minor)}` : compactAmount(minor);
}

/**
 * Round values for an axis that covers `low`…`high`: about `count` steps of 1, 2 or 5 × 10ⁿ, from a multiple of the
 * step at or below `low` to one at or above `high`. A flat range still gets two ticks.
 */
export function niceTicks(low: number, high: number, count = 3): number[] {
  const span = high - low || Math.abs(high) || 1;
  const raw = span / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * magnitude >= raw) ?? 10) * magnitude;
  const start = Math.floor(low / step) * step;
  const end = Math.max(Math.ceil(high / step) * step, start + step);
  const ticks: number[] = [];
  for (let value = start; value <= end + step / 2; value += step) ticks.push(Math.round(value));
  return ticks;
}
