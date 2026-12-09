import { describe, expect, it } from 'vitest';
import { parseAmountInput, parseSignedAmountInput } from './moneyInput';

describe('parseAmountInput', () => {
  it('accepts dot and comma decimals and thousands spaces', () => {
    expect(parseAmountInput('12.5')).toBe('12.50');
    expect(parseAmountInput('12,50')).toBe('12.50');
    expect(parseAmountInput(' 1 234,5 ')).toBe('1234.50');
  });

  it('rejects zero, negatives, more than 2 decimals and text', () => {
    for (const raw of ['', '0', '0.00', '-5', '1.234', 'abc', '1..2']) {
      expect(parseAmountInput(raw), raw).toBeNull();
    }
  });

  it('rejects an amount too large to store instead of throwing', () => {
    expect(parseAmountInput('99999999999999999999')).toBeNull();
  });
});

describe('parseSignedAmountInput', () => {
  it('accepts negatives with a hyphen or a minus sign', () => {
    expect(parseSignedAmountInput('-50')).toBe('-50.00');
    expect(parseSignedAmountInput('−50,5')).toBe('-50.50');
    expect(parseSignedAmountInput(' - 20')).toBe('-20.00');
  });

  it('accepts positives and zero, with no negative zero', () => {
    expect(parseSignedAmountInput('1450')).toBe('1450.00');
    expect(parseSignedAmountInput('0')).toBe('0.00');
    expect(parseSignedAmountInput('-0')).toBe('0.00');
  });

  it('rejects text, 3 decimals, a double sign and an amount too large to store', () => {
    for (const raw of ['', '-', 'abc', '1.234', '--5', '+5', '99999999999999999999']) {
      expect(parseSignedAmountInput(raw), raw).toBeNull();
    }
  });
});
