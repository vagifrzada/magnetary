import type { RoiView } from '@magnetary/shared';

/** One transfer of a wallet. `usdMinor` is its value in USD cents at the time, or null when no price was found. */
export type RoiEntry = { direction: 'in' | 'out'; usdMinor: number | null; hidden: boolean };

export type RoiUsd = RoiView;

/**
 * ROI in USD cents. `in` is the value of what arrived, `netIn` is `in` minus the value of what left, and the ROI is
 * what the wallet holds now minus `netIn`. Gas is not an outflow: it already lowers `valueUsdMinor`. Transfers with no
 * price and transfers of a token hidden by hand are left out.
 */
export function roiOf(entries: RoiEntry[], valueUsdMinor: number): RoiUsd {
  let inMinor = 0;
  let netInMinor = 0;
  for (const entry of entries) {
    if (entry.usdMinor === null || entry.hidden) continue;
    if (entry.direction === 'in') {
      inMinor += entry.usdMinor;
      netInMinor += entry.usdMinor;
    } else {
      netInMinor -= entry.usdMinor;
    }
  }
  const roiMinor = valueUsdMinor - netInMinor;
  return { inMinor, netInMinor, roiMinor, roiPct: inMinor > 0 ? roiMinor / inMinor : null };
}
