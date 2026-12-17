import { toMinor } from '../../money';

/** floor(current × 100 / target), in integer hundredths; may pass 100. */
export function goalPercent(current: string, target: string): number {
  return Math.floor((toMinor(current) * 100) / toMinor(target));
}
