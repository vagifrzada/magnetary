import { describe, expect, it } from 'vitest';
import { rawToDecimal, usdMinorOf } from '../src/modules/crypto/units';

describe('rawToDecimal', () => {
  it('formats raw amounts without trailing zeros or an exponent', () => {
    expect([rawToDecimal('1500000', 6), rawToDecimal('5', 9), rawToDecimal('0', 18)]).toEqual([
      '1.5',
      '0.000000005',
      '0',
    ]);
  });

  it('keeps every digit of an amount above 2^53', () => {
    expect(rawToDecimal('123456789012345678901234', 18)).toBe('123456.789012345678901234');
  });

  it('drops the point when the amount is whole', () => {
    expect([rawToDecimal('2000000', 6), rawToDecimal('7', 0), rawToDecimal('1000000000000000000', 18)]).toEqual([
      '2',
      '7',
      '1',
    ]);
  });
});

describe('usdMinorOf', () => {
  it('keeps exact value for huge amounts and tiny prices', () => {
    expect(usdMinorOf('1000000000000000000000', 9, 3e-9)).toBe(300000);
    expect(usdMinorOf('123456789012345678901234', 18, 1485.114332)).toBe(18334744674);
  });

  it('rounds half away from zero to whole cents', () => {
    expect(usdMinorOf('5', 0, 0.001)).toBe(1);
    expect(usdMinorOf('4', 0, 0.001)).toBe(0);
    expect(usdMinorOf('1', 0, 0.015)).toBe(2);
  });

  it('prices a zero amount and a plain dollar amount', () => {
    expect(usdMinorOf('0', 18, 1485.114332)).toBe(0);
    expect(usdMinorOf('2500000', 6, 1)).toBe(250);
  });

  it('is not thrown off by prices that print in exponent form', () => {
    expect(usdMinorOf('1000000000000000000', 18, 1e9)).toBe(1e11);
    expect(usdMinorOf('1000000000000000000', 18, 4.2e-7)).toBe(0);
    expect(usdMinorOf('1000000000000000000000000', 18, 4.2e-7)).toBe(42);
  });

  it('is null when the value passes Number.MAX_SAFE_INTEGER cents', () => {
    // 9,007,199,254,740,991 cents is the largest value that stays exact.
    expect(usdMinorOf('9007199254740991', 0, 0.01)).toBe(9007199254740991);
    expect(usdMinorOf('9007199254740992', 0, 0.01)).toBeNull();
    expect(usdMinorOf('90071992547409', 0, 1)).toBe(9007199254740900);
    expect(usdMinorOf('90071992547410', 0, 1)).toBeNull();
    expect(usdMinorOf('1000000000000000000', 9, 1e12)).toBeNull();
  });
});
