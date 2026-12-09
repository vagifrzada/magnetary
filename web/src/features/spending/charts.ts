import type { SpendingView } from '@board/shared';

type Point = { x: number; y: number };

/**
 * Joins the points into an SVG path. x runs over [minX, maxX] → [0, width] (a single x maps to 0) and
 * y over [min(0, minY), maxY] → [height, 0] (an empty range maps to `height`). Coordinates are integers.
 */
export function linePath(points: Point[], width: number, height: number): string {
  if (points.length === 0) return '';
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(0, ...ys);
  const maxY = Math.max(...ys);

  return points
    .map(({ x, y }, index) => {
      const px = maxX === minX ? 0 : ((x - minX) / (maxX - minX)) * width;
      const py = maxY === minY ? height : height - ((y - minY) / (maxY - minY)) * height;
      return `${index === 0 ? 'M' : 'L'}${Math.round(px)},${Math.round(py)}`;
    })
    .join(' ');
}

/**
 * Scales `[column][segment]` amounts so the tallest column fills `height`, and stacks each column's
 * segments from the bottom. A segment's `y` is its top edge.
 */
export function stackColumns(totals: number[][], height: number): { y: number; h: number }[][] {
  const tallest = Math.max(0, ...totals.map((column) => column.reduce((sum, value) => sum + value, 0)));
  return totals.map((column) => {
    let stacked = 0;
    return column.map((value) => {
      const h = tallest === 0 ? 0 : (value * height) / tallest;
      stacked += h;
      return { y: height - stacked, h };
    });
  });
}

export type ChartCategory = { name: string; totals: number[]; slot: number };

/**
 * Orders categories by their total over the whole window (largest first) and gives each a colour slot.
 * With more categories than `slots`, the smallest ones are summed into "Other", which takes the last slot.
 * The ranking uses every month returned, so a category keeps its colour whichever months are shown.
 */
export function foldCategories(
  categories: SpendingView['categories'],
  slots: number,
): ChartCategory[] {
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const ranked = [...categories].sort((a, b) => sum(b.totals) - sum(a.totals));
  if (ranked.length <= slots) {
    return ranked.map(({ name, totals }, slot) => ({ name, totals, slot }));
  }
  const shown = ranked.slice(0, slots - 1);
  const other = ranked
    .slice(slots - 1)
    .reduce<number[]>(
      (totals, category) => totals.map((value, index) => value + (category.totals[index] ?? 0)),
      ranked[0].totals.map(() => 0),
    );
  return [
    ...shown.map(({ name, totals }, slot) => ({ name, totals, slot })),
    { name: 'Other', totals: other, slot: slots - 1 },
  ];
}

/**
 * Caspian tinted toward the page surface, one hue and lightness falling in even steps (checked with the
 * dataviz ordinal validator against #F4F8F7: monotone, steps over 0.06 L, lightest 2.1:1). The last slot is "Other".
 */
export const CATEGORY_COLORS = [
  '#0e3b43',
  '#2b5259',
  '#476a70',
  '#648186',
  '#80999c',
  '#9db0b3',
] as const;

const monthFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const shortMonthFormatter = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
const dateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

/** '2026-12' → 'December 2026' */
export function formatMonthYear(month: string): string {
  return monthFormatter.format(new Date(`${month}-01T00:00:00Z`));
}

/** '2026-12' → 'Dec' */
export function formatShortMonth(month: string): string {
  return shortMonthFormatter.format(new Date(`${month}-01T00:00:00Z`));
}

/** '2026-12-01' → 'Dec 1, 2026' */
export function formatFullDate(date: string): string {
  return dateFormatter.format(new Date(`${date}T00:00:00Z`));
}
