import { describe, expect, it } from 'vitest';
import {
  CURRENCIES,
  DISPLAY_CURRENCIES,
  formatMoney,
  fromMinor,
  limitState,
  parseMoneyInput,
  roundHalfAwayFromZero,
  toMinor,
} from '../src/money';

describe('currencies', () => {
  it('lists the account and display currencies', () => {
    expect(CURRENCIES).toEqual(['AZN', 'USD', 'EUR', 'GEL', 'TRY', 'RUB', 'GBP']);
    expect(DISPLAY_CURRENCIES).toEqual(['USD', 'AZN']);
  });
});

describe('toMinor', () => {
  it('converts decimal strings to integer minor units', () => {
    expect(toMinor('12.5')).toBe(1250);
    expect(toMinor('-3')).toBe(-300);
    expect(toMinor('12.50')).toBe(1250);
    expect(toMinor('0.07')).toBe(7);
    expect(toMinor('-0.07')).toBe(-7);
  });

  it('never returns negative zero', () => {
    expect(Object.is(toMinor('-0'), 0)).toBe(true);
  });

  it('rejects more than two decimals and anything that is not a plain number', () => {
    expect(() => toMinor('1.234')).toThrow();
    for (const bad of ['', 'abc', '1e3', '12,5', '.5', '5.', '+5', ' 5']) expect(() => toMinor(bad)).toThrow();
  });
});

describe('fromMinor', () => {
  it('formats minor units as a plain decimal string', () => {
    expect(fromMinor(-1250)).toBe('-12.50');
    expect(fromMinor(7)).toBe('0.07');
    expect(fromMinor(0)).toBe('0.00');
    expect(fromMinor(123456789)).toBe('1234567.89');
  });
});

describe('roundHalfAwayFromZero', () => {
  it('rounds halves away from zero', () => {
    expect(roundHalfAwayFromZero(2.5)).toBe(3);
    expect(roundHalfAwayFromZero(-2.5)).toBe(-3);
    expect(roundHalfAwayFromZero(2.4)).toBe(2);
    expect(roundHalfAwayFromZero(-2.6)).toBe(-3);
  });

  it('never returns negative zero', () => {
    expect(Object.is(roundHalfAwayFromZero(-0.2), 0)).toBe(true);
  });
});

describe('formatMoney', () => {
  it('prefixes USD with $ and groups thousands', () => {
    expect(formatMoney(1243000, 'USD')).toBe('$12,430.00');
    expect(formatMoney(-750, 'USD')).toBe('-$7.50');
  });

  it('suffixes AZN with the manat sign', () => {
    expect(formatMoney(90000, 'AZN')).toBe('900.00 ₼');
    expect(formatMoney(-123456789, 'AZN')).toBe('-1,234,567.89 ₼');
  });

  it('suffixes other currencies with their code', () => {
    expect(formatMoney(1200, 'EUR')).toBe('12.00 EUR');
  });
});

describe('parseMoneyInput', () => {
  it('accepts comma decimals and spaces from phone keyboards', () => {
    expect(parseMoneyInput('12,50')).toBe('12.50');
    expect(parseMoneyInput(' 1 234,5 ')).toBe('1234.50');
    expect(parseMoneyInput('7')).toBe('7.00');
    expect(parseMoneyInput('12.5')).toBe('12.50');
    expect(parseMoneyInput('0')).toBe('0.00');
  });

  it('returns null for anything else', () => {
    for (const bad of ['', 'abc', '1.234', '-5', '1,2,3']) expect(parseMoneyInput(bad)).toBeNull();
  });
});

describe('limitState', () => {
  it('is ok below 80%, warn from 80% and over from 100%', () => {
    expect(limitState(79, 100)).toBe('ok');
    expect(limitState(80, 100)).toBe('warn');
    expect(limitState(100, 100)).toBe('over');
  });

  it('treats a zero limit as over once anything is spent', () => {
    expect(limitState(1, 0)).toBe('over');
    expect(limitState(0, 0)).toBe('ok');
  });
});
