import type { AnalyticsCategory } from '@board/shared';
import { describe, expect, it } from 'vitest';
import { barHeights, compactAmount, donutSlices, foldCategories, paceGeometry } from './geometry';

describe('paceGeometry', () => {
  const size = { width: 300, height: 100 };

  it('puts day d on a common axis and each value on a scale shared by both months and the projection', () => {
    expect(
      paceGeometry({ thisMonth: [100, 200], lastMonth: [100, 300, 400], daysInMonth: 3, projectedMinor: 400 }, size),
    ).toEqual({
      thisMonth: '0,75 150,50',
      lastMonth: '0,75 150,25 300,0',
      projection: '150,50 300,0',
      last: { x: 150, y: 50 },
    });
  });

  it('runs the axis to the longer of the two months', () => {
    const lines = paceGeometry(
      { thisMonth: [100], lastMonth: [100, 100, 100, 100, 100], daysInMonth: 3, projectedMinor: 200 },
      size,
    );

    expect(lines.lastMonth.split(' ').map((point) => point.split(',')[0])).toEqual(['0', '75', '150', '225', '300']);
    // The projection ends on this month's last day, which is the third of five on that axis.
    expect(lines.projection).toBe('0,50 150,0');
  });

  it('draws every line along the bottom when nothing was spent, and no projection without one', () => {
    const lines = paceGeometry({ thisMonth: [0, 0], lastMonth: [0, 0, 0], daysInMonth: 3, projectedMinor: null }, size);

    expect(lines).toEqual({
      thisMonth: '0,100 150,100',
      lastMonth: '0,100 150,100 300,100',
      projection: null,
      last: { x: 150, y: 100 },
    });
    expect(paceGeometry({ thisMonth: [0], lastMonth: [0], daysInMonth: 1, projectedMinor: 0 }, size).thisMonth).toBe(
      '0,100',
    );
  });

  it('has no last point and no projection before the first day has a value', () => {
    const lines = paceGeometry({ thisMonth: [], lastMonth: [5], daysInMonth: 2, projectedMinor: 10 }, size);

    expect(lines).toMatchObject({ thisMonth: '', projection: null, last: null });
  });

  it('never writes NaN or Infinity', () => {
    const { thisMonth, lastMonth, projection } = paceGeometry(
      { thisMonth: [0], lastMonth: [], daysInMonth: 1, projectedMinor: 0 },
      size,
    );

    expect(`${thisMonth} ${lastMonth} ${projection}`).not.toMatch(/NaN|Infinity/);
  });
});

describe('donutSlices', () => {
  it('gives each value a dash in proportion and offsets it by the dashes before it', () => {
    expect(donutSlices([1, 1, 2], 100)).toEqual([
      { dash: 25, offset: 0 },
      { dash: 25, offset: -25 },
      { dash: 50, offset: -50 },
    ]);
  });

  it('gives no slices when every value is 0', () => {
    expect(donutSlices([0, 0], 100)).toEqual([]);
    expect(donutSlices([], 100)).toEqual([]);
  });
});

describe('foldCategories', () => {
  const category = (name: string, spentMinor: number, over = false): AnalyticsCategory => ({
    categoryId: name,
    name,
    spentMinor,
    over,
  });

  it('leaves seven or fewer as they are', () => {
    const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name, i) => category(name, 100 - i));

    expect(foldCategories(seven)).toEqual(seven);
    expect(foldCategories([])).toEqual([]);
  });

  it('keeps an over-limit category that would have been folded, and sums the rest into Other categories last', () => {
    const nine = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((name, i) =>
      category(name, 90 - i * 10, name === 'h'),
    );

    const folded = foldCategories(nine);

    expect(folded.map((row) => row.name)).toEqual(['a', 'b', 'c', 'd', 'e', 'h', 'Other categories']);
    expect(folded.at(-1)).toEqual({
      categoryId: null,
      name: 'Other categories',
      spentMinor: 40 + 30 + 10,
      over: false,
    });
    expect(folded.find((row) => row.name === 'h')).toMatchObject({ over: true, spentMinor: 20 });
  });

  it('treats the seeded Other category as a category like any other', () => {
    const rows = ['a', 'b', 'c', 'd', 'e', 'f', 'Other', 'h'].map((name, i) => category(name, 80 - i * 10));

    const folded = foldCategories(rows);

    expect(folded.map((row) => row.name)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'Other categories']);
    expect(folded.at(-1)).toEqual({ categoryId: null, name: 'Other categories', spentMinor: 20 + 10, over: false });
  });

  it('never returns more than the slots, even when most categories are over', () => {
    const rows = Array.from({ length: 10 }, (_, i) => category(`c${i}`, 100 - i, true));

    const folded = foldCategories(rows);

    expect(folded).toHaveLength(7);
    expect(folded.reduce((sum, row) => sum + row.spentMinor, 0)).toBe(
      rows.reduce((sum, row) => sum + row.spentMinor, 0),
    );
    expect(folded.at(-1)).toMatchObject({ categoryId: null, name: 'Other categories', over: false });
  });

  it('takes the number of slots as a second argument', () => {
    const four = ['a', 'b', 'c', 'd'].map((name, i) => category(name, 40 - i));

    expect(foldCategories(four, 3).map((row) => row.name)).toEqual(['a', 'b', 'Other categories']);
  });
});

describe('barHeights', () => {
  it('scales the tallest value to the height', () => {
    expect(barHeights([0, 50, 100], 80)).toEqual([0, 40, 80]);
  });

  it('gives zeros when every value is 0', () => {
    expect(barHeights([0, 0, 0], 80)).toEqual([0, 0, 0]);
    expect(barHeights([], 80)).toEqual([]);
  });
});

describe('compactAmount', () => {
  it.each([
    [0, '0'],
    [84000, '840'],
    [99950, '1k'],
    [290000, '2.9k'],
    [300000, '3k'],
    [299950, '3k'],
    [99999950, '1M'],
    [123456789, '1.2M'],
    [1000000000, '10M'],
  ])('writes %i minor units as %s', (minor, text) => {
    expect(compactAmount(minor)).toBe(text);
  });
});
