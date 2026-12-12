import { describe, expect, it } from 'vitest';
import { CATEGORY_COLORS, foldCategories, linePath, stackColumns } from './charts';

describe('linePath', () => {
  it('maps the first point to the bottom left and the last to the top right', () => {
    expect(
      linePath(
        [
          { x: 0, y: 0 },
          { x: 1, y: 10 },
        ],
        100,
        50,
      ),
    ).toBe('M0,50 L100,0');
  });

  it('puts a single point on the left edge', () => {
    expect(linePath([{ x: 0, y: 5 }], 100, 50)).toBe('M0,0');
  });

  it('draws a flat line on the bottom when the value range is empty', () => {
    expect(
      linePath(
        [
          { x: 0, y: 0 },
          { x: 2, y: 0 },
        ],
        100,
        50,
      ),
    ).toBe('M0,50 L100,50');
  });

  it('measures from zero, so a series that stays high does not start at the bottom', () => {
    expect(
      linePath(
        [
          { x: 10, y: 50 },
          { x: 20, y: 100 },
        ],
        100,
        100,
      ),
    ).toBe('M0,50 L100,0');
  });

  it('reaches below zero when a value is negative', () => {
    expect(
      linePath(
        [
          { x: 0, y: -10 },
          { x: 1, y: 0 },
          { x: 2, y: 10 },
        ],
        100,
        100,
      ),
    ).toBe('M0,100 L50,50 L100,0');
  });

  it('spaces points by their x values, not their position in the list', () => {
    expect(
      linePath(
        [
          { x: 0, y: 10 },
          { x: 1, y: 10 },
          { x: 10, y: 10 },
        ],
        100,
        50,
      ),
    ).toBe('M0,0 L10,0 L100,0');
  });

  it('rounds every coordinate to an integer', () => {
    expect(
      linePath(
        [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
          { x: 3, y: 3 },
        ],
        100,
        10,
      ),
    ).toBe('M0,10 L33,7 L100,0');
  });

  it('gives no path for no points', () => {
    expect(linePath([], 100, 50)).toBe('');
  });
});

describe('stackColumns', () => {
  it('scales the largest column to the full height and stacks segments from the bottom', () => {
    expect(
      stackColumns(
        [
          [10, 30],
          [20, 0],
        ],
        100,
      ),
    ).toEqual([
      [
        { y: 75, h: 25 },
        { y: 0, h: 75 },
      ],
      [
        { y: 50, h: 50 },
        { y: 50, h: 0 },
      ],
    ]);
  });

  it('draws nothing for columns that are all zero', () => {
    expect(stackColumns([[0, 0], [0]], 100)).toEqual([
      [
        { y: 100, h: 0 },
        { y: 100, h: 0 },
      ],
      [{ y: 100, h: 0 }],
    ]);
  });

  it('handles no columns', () => {
    expect(stackColumns([], 100)).toEqual([]);
  });
});

describe('foldCategories', () => {
  const category = (name: string, totals: number[]) => ({ categoryId: name, name, totals });

  it('orders categories by their total over the window, largest first', () => {
    const folded = foldCategories(
      [category('Small', [1, 1]), category('Big', [10, 10]), category('Mid', [5, 0])],
      6,
    );
    expect(folded.map((c) => c.name)).toEqual(['Big', 'Mid', 'Small']);
    expect(folded.map((c) => c.slot)).toEqual([0, 1, 2]);
  });

  it('keeps every category when they fit the slots', () => {
    const folded = foldCategories([category('A', [3]), category('B', [2])], 2);
    expect(folded).toEqual([
      { name: 'A', totals: [3], slot: 0 },
      { name: 'B', totals: [2], slot: 1 },
    ]);
  });

  it('folds the categories beyond the slots into one Other that takes the last slot', () => {
    const folded = foldCategories(
      [
        category('A', [50, 0]),
        category('B', [40, 0]),
        category('C', [30, 1]),
        category('D', [20, 2]),
        category('E', [10, 3]),
      ],
      3,
    );
    expect(folded).toEqual([
      { name: 'A', totals: [50, 0], slot: 0 },
      { name: 'B', totals: [40, 0], slot: 1 },
      { name: 'Other', totals: [60, 6], slot: 2 },
    ]);
  });

  it('gives nothing for no categories', () => {
    expect(foldCategories([], 6)).toEqual([]);
  });
});

describe('CATEGORY_COLORS', () => {
  it('runs through the Playground chart tones: teal, blush, lilac, butter, mint, slate, then ink for Other', () => {
    expect(CATEGORY_COLORS.map((color) => color.toLowerCase())).toEqual([
      '#0e3b43',
      '#e8728a',
      '#8b7be8',
      '#e5b92e',
      '#4fb08c',
      '#9aa3b2',
      '#18202b',
    ]);
  });
});
