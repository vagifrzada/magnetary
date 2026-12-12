import { describe, expect, it } from 'vitest';
import { halfTileFigureSize } from './figureSize';

describe('halfTileFigureSize', () => {
  it.each([
    ['$0.00', 'text-[26px]'],
    ['$1,284.00', 'text-[26px]'],
    ['1,284.00 ₼', 'text-[26px]'],
    ['-$1,284.00', 'text-[26px]'],
    ['$12,345.67', 'text-[22px]'],
    ['$123,456.78', 'text-[22px]'],
    ['1,234,567.89 ₼', 'text-[18px]'],
    ['$12,345,678.90', 'text-[18px]'],
  ])('sizes %s by its digits: %s', (figure, size) => {
    expect(halfTileFigureSize(figure)).toBe(size);
  });
});
