import { describe, expect, it } from 'vitest';
import { IsoDate, MoneyString, Month, PositiveMoneyString } from '../src/schemas';

const ok = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('MoneyString', () => {
  it('accepts signed decimals with up to two places', () => {
    for (const good of ['12', '12.5', '12.50', '-3', '-0.07', '0']) expect(ok(MoneyString, good), good).toBe(true);
  });

  it('rejects more decimals, commas and exponents', () => {
    expect(MoneyString.safeParse('12.505').success).toBe(false);
    expect(MoneyString.safeParse('12,5').success).toBe(false);
    expect(MoneyString.safeParse('1e3').success).toBe(false);
    for (const bad of ['', '.5', '5.', '+5', ' 5', 12.5]) expect(ok(MoneyString, bad), String(bad)).toBe(false);
  });
});

describe('PositiveMoneyString', () => {
  it('accepts amounts above zero', () => {
    for (const good of ['0.01', '12', '12.50']) expect(ok(PositiveMoneyString, good), good).toBe(true);
  });

  it('rejects zero, negatives and malformed amounts', () => {
    for (const bad of ['0', '0.00', '-5', '12.505', '12,5']) expect(ok(PositiveMoneyString, bad), bad).toBe(false);
  });
});

describe('IsoDate', () => {
  it('accepts real YYYY-MM-DD dates only', () => {
    expect(ok(IsoDate, '2026-12-08')).toBe(true);
    expect(ok(IsoDate, '2028-02-29')).toBe(true);
    for (const bad of ['2026-02-30', '2026-13-01', '2026-12-8', '08.12.2026']) expect(ok(IsoDate, bad), bad).toBe(false);
  });
});

describe('Month', () => {
  it('accepts YYYY-MM with months 01 to 12', () => {
    expect(ok(Month, '2026-01')).toBe(true);
    expect(ok(Month, '2026-12')).toBe(true);
    expect(Month.safeParse('2026-13').success).toBe(false);
    for (const bad of ['2026-00', '2026-1', '2026-12-01']) expect(ok(Month, bad), bad).toBe(false);
  });
});
