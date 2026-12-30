import type { CalculatorInputs, ScreenshotView } from '@magnetary/shared';

/**
 * The inputs with the position of a screenshot, or null when it showed no price. A price it did not show is emptied, so
 * the last trade's never slips into this one; a target in R or % stays, as it holds for any trade. The coin, the
 * amount at risk and the leverage are the person's own.
 */
export function filled(inputs: CalculatorInputs, { side, entry, stop, targets }: ScreenshotView) {
  if (entry === null && stop === null && targets.length === 0) return null;
  const target: Partial<CalculatorInputs> =
    targets[0] !== undefined ? { tpMode: 'price', tp: targets[0] } : inputs.tpMode === 'price' ? { tp: '' } : {};
  return {
    ...inputs,
    side: side ?? inputs.side,
    entry: entry ?? '',
    slMode: 'price' as const,
    sl: stop ?? '',
    ...target,
  };
}
