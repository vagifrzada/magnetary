import { describe, expect, it } from 'vitest';
import { compute, DEFAULT_COSTS, DEFAULT_INPUTS, evaluate } from './compute';
import { patched } from './format';

describe('the position calculator', () => {
  it('sizes the owner’s Numi example: 30 to lose, 2.01 % stop, 7.40 % target', () => {
    const { position } = compute({ ...DEFAULT_INPUTS, tpMode: 'pct', tp: '7,40' }, DEFAULT_COSTS);
    expect(position?.size).toBeCloseTo(1492.54, 2);
    expect(position?.margin).toBeCloseTo(149.25, 2);
    expect(position?.target?.gross).toBeCloseTo(110.45, 2);
    // 0.05 % of 1,492.54 going in and of 1,462.54 at the stop.
    expect(position?.stop.net).toBeCloseTo(31.48, 2);
  });

  it('fits the fees into the loss, and takes a short’s stop above the entry', () => {
    const inputs = { ...DEFAULT_INPUTS, side: 'short' as const, entry: '100', slMode: 'price' as const, sl: '105' };
    const { position, targetPrice } = compute(inputs, { ...DEFAULT_COSTS, fitFees: true });
    expect(position?.stop.net).toBeCloseTo(30, 10);
    expect(targetPrice).toBeCloseTo(85, 10);
    expect(compute({ ...inputs, sl: '95' }, DEFAULT_COSTS).errors.sl).toBe('stopBelow');
  });

  it('warns when the liquidation comes before the stop, and says the leverage that is safe', () => {
    const at = (leverage: string) => compute({ ...DEFAULT_INPUTS, sl: '5', leverage }, DEFAULT_COSTS).position!;
    expect(at('25').liquidation?.beforeStop).toBe(true);
    const safe = at('25').safeLeverage;
    expect(at(String(safe)).liquidation?.beforeStop).toBe(false);
    expect(at(String(safe + 1)).liquidation?.beforeStop).toBe(true);
    expect(at('1').liquidation).toBeNull();
  });

  it('reads commas, dots, grouping and small sums', () => {
    const read = ['2,01', '1.492,54', '1,492.54', '1.000.000', '1500 / 50', '(2+3)*4', ''].map(evaluate);
    expect(read).toEqual([2.01, 1492.54, 1492.54, 1000000, 30, 20, null]);
    expect(['abc', '5*', '1/0'].map(evaluate)).toEqual([NaN, NaN, NaN]);
  });

  it('keeps the trade when a field changes its unit', () => {
    const inputs = { ...DEFAULT_INPUTS, entry: '200', sl: '2', tp: '3' };
    const byPrice = patched(inputs, { slMode: 'price' }, compute(inputs, DEFAULT_COSTS));
    expect(byPrice.sl).toBe('196');
    expect(patched(inputs, { tpMode: 'pct' }, compute(inputs, DEFAULT_COSTS)).tp).toBe('6');
  });
});
