import { describe, expect, it } from 'vitest';
import { HttpError } from '../src/errors';
import { amountToMinor } from '../src/money';

describe('amountToMinor', () => {
  it('turns a decimal amount into minor units', () => {
    expect(amountToMinor('1500.00', 'amount')).toBe(150000);
    expect(amountToMinor('12.5', 'amount')).toBe(1250);
    expect(amountToMinor('0.07', 'amount')).toBe(7);
  });

  it('keeps the sign of a negative amount', () => {
    expect(amountToMinor('-120.50', 'amount')).toBe(-12050);
  });

  it('answers 400 validation naming the field when the amount is too large to store', () => {
    let caught: unknown;
    try {
      amountToMinor('99999999999999999.00', 'openingBalance');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(HttpError);
    expect(caught).toMatchObject({
      status: 400,
      code: 'validation',
      details: [{ path: ['openingBalance'], message: 'That amount is too large.' }],
    });
  });
});
