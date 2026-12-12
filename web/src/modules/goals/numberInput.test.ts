import { describe, expect, it } from 'vitest';
import { goalNumberInput, readGoalNumber } from './numberInput';

describe('readGoalNumber', () => {
  it.each([
    ['2500', '2500.00'],
    ['2 500', '2500.00'],
    ['1240,5', '1240.50'],
    [' 0.75 ', '0.75'],
    ['0', '0.00'],
    ['0012', '12.00'],
    ['999999999.99', '999999999.99'],
  ])('reads %j as %s', (raw, value) => {
    expect(readGoalNumber(raw)).toEqual({ ok: true, value });
  });

  it.each([
    ['', 'empty'],
    ['-5', 'negative'],
    ['−5', 'negative'],
    ['1000000000', 'too_large'],
    ['1.234', 'invalid'],
    ['2,500', 'invalid'],
    ['1e3', 'invalid'],
    ['12.', 'invalid'],
    ['abc', 'invalid'],
  ])('refuses %j as %s', (raw, reason) => {
    expect(readGoalNumber(raw)).toEqual({ ok: false, reason });
  });
});

describe('goalNumberInput', () => {
  it.each([
    ['2500.00', '2500'],
    ['1240.50', '1240.50'],
  ])('starts a field with %s as %s, with no thousands comma', (value, text) => {
    expect(goalNumberInput(value)).toBe(text);
  });
});
