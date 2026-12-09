import { formatMoney } from '@board/shared';
import { useId } from 'react';
import { formatMonthYear } from '../../lib/format';
import {
  CATEGORY_COLORS,
  foldCategories,
  formatFullDate,
  formatShortMonth,
  linePath,
  stackColumns,
} from './charts';
import type { NetworthData, SpendingData } from './hooks';

// Charts sit on the surface colour, which is what the palette was validated against and what separates segments.
const SURFACE = '#F4F8F7';
const WIDTH = 360;
const MAX_BAR = 24;
const GAP = 2;
const RADIUS = 4;

/** A segment's outline: square at the baseline side, with the top corners rounded on the topmost one. */
function segmentPath(x: number, y: number, w: number, h: number, roundTop: boolean): string {
  const r = roundTop ? Math.min(RADIUS, w / 2, h) : 0;
  return [
    `M${x},${y + h}`,
    `V${y + r}`,
    r > 0 ? `a${r},${r} 0 0 1 ${r},${-r}` : `V${y}`,
    `H${x + w - r}`,
    r > 0 ? `a${r},${r} 0 0 1 ${r},${r}` : '',
    `V${y + h}`,
    'Z',
  ].join(' ');
}

type StackedColumnsProps = { data: SpendingData; shown: 6 | 12 };

/** Spending per month as columns stacked by category, with a legend and a hidden table. */
export function StackedColumns({ data, shown }: StackedColumnsProps) {
  const titleId = useId();
  const currency = data.currency;
  const from = Math.max(0, data.months.length - shown);
  const months = data.months.slice(from);
  // The colours come from ranking over every month returned, so they do not change with the toggle.
  // A category with no spending in the months shown stays out of the legend and the table.
  const categories = foldCategories(data.categories, CATEGORY_COLORS.length)
    .map((category) => ({ ...category, totals: category.totals.slice(from) }))
    .filter((category) => category.totals.some((total) => total !== 0));
  const columns = months.map((_, m) => categories.map((category) => category.totals[m] ?? 0));
  const sums = columns.map((column) => column.reduce((a, b) => a + b, 0));
  const tallest = Math.max(0, ...sums);

  if (tallest === 0) {
    return <p className="px-2 py-3 text-base text-ink/65">No spending in these months yet.</p>;
  }

  const top = 24;
  const plotHeight = 140;
  const stacks = stackColumns(columns, plotHeight);
  const slot = WIDTH / months.length;
  const barWidth = Math.min(MAX_BAR, slot * 0.62);
  const title = `Spending by month, last ${shown} months, stacked by category`;

  return (
    <div>
      <div className="rounded-2xl bg-surface px-3 pt-3 pb-2">
        <svg
          viewBox={`0 0 ${WIDTH} ${top + plotHeight + 26}`}
          role="img"
          aria-labelledby={titleId}
          className="block h-auto w-full"
        >
          <title id={titleId}>{title}</title>
          <text x={0} y={12} className="num fill-ink/65 text-[11px]">
            {formatMoney(tallest, currency)}
          </text>
          <line x1={0} x2={WIDTH} y1={top} y2={top} className="stroke-caspian/15" strokeWidth={1} />
          <line
            x1={0}
            x2={WIDTH}
            y1={top + plotHeight}
            y2={top + plotHeight}
            className="stroke-caspian/30"
            strokeWidth={1}
          />
          {months.map((month, m) => {
            const x = m * slot + (slot - barWidth) / 2;
            const filled = stacks[m]
              .map((segment, s) => ({ ...segment, slot: categories[s].slot }))
              .filter((segment) => segment.h > 0);
            return (
              <g key={month}>
                <title>{`${formatMonthYear(month)}: ${formatMoney(sums[m], currency)}`}</title>
                {filled.map((segment, index) => {
                  const above = index < filled.length - 1;
                  const below = index > 0;
                  const y = top + segment.y + (above ? GAP / 2 : 0);
                  const h = Math.max(segment.h - (above ? GAP / 2 : 0) - (below ? GAP / 2 : 0), 1);
                  return (
                    <path
                      key={segment.slot}
                      d={segmentPath(x, y, barWidth, h, !above)}
                      fill={CATEGORY_COLORS[segment.slot]}
                    />
                  );
                })}
                <text
                  x={m * slot + slot / 2}
                  y={top + plotHeight + 17}
                  textAnchor="middle"
                  className="fill-ink/65 text-[11px]"
                >
                  {formatShortMonth(month)}
                </text>
              </g>
            );
          })}
        </svg>
        <ul aria-label="Categories" className="mt-1 flex flex-wrap gap-x-4 gap-y-1.5 px-1 pb-1">
          {categories.map((category) => (
            <li key={category.slot} className="flex items-center gap-1.5 text-sm text-ink">
              <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3">
                <rect
                  data-swatch=""
                  width={12}
                  height={12}
                  rx={3}
                  fill={CATEGORY_COLORS[category.slot]}
                />
              </svg>
              {category.name}
            </li>
          ))}
        </ul>
      </div>
      <div className="sr-only">
        <table>
          <caption>Spending by month and category</caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              {categories.map((category) => (
                <th key={category.slot} scope="col">
                  {category.name}
                </th>
              ))}
              <th scope="col">Total</th>
            </tr>
          </thead>
          <tbody>
            {months.map((month, m) => (
              <tr key={month}>
                <th scope="row">{formatMonthYear(month)}</th>
                {columns[m].map((value, s) => (
                  <td key={categories[s].slot}>{formatMoney(value, currency)}</td>
                ))}
                <td>{formatMoney(sums[m], currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const DAY_MS = 86_400_000;

type NetWorthLineProps = { data: NetworthData };

/** The net worth line over the history, with the low and high marked, a hidden table and an end dot. */
export function NetWorthLine({ data }: NetWorthLineProps) {
  const titleId = useId();
  const { points, currency } = data;

  if (points.length < 2) {
    return (
      <p className="px-2 py-3 text-base text-ink/65">
        Net worth history starts after the first full day.
      </p>
    );
  }

  const first = points[0];
  const last = points[points.length - 1];
  const low = Math.min(...points.map((point) => point.totalMinor));
  const high = Math.max(...points.map((point) => point.totalMinor));
  // The line fills the height between the low and the high, so a small climb on a large total stays visible.
  const base = high > low ? low : 0;
  const padX = 8;
  const top = 24;
  const plotWidth = WIDTH - padX * 2;
  const plotHeight = 110;
  const series = points.map((point) => ({
    x: Date.parse(`${point.date}T00:00:00Z`) / DAY_MS,
    y: point.totalMinor - base,
  }));
  const d = linePath(series, plotWidth, plotHeight);
  const end = d
    .slice(d.lastIndexOf('L') + 1)
    .split(',')
    .map(Number);
  const title = `Net worth, last 365 days, from ${formatMoney(first.totalMinor, currency)} on ${formatFullDate(first.date)} to ${formatMoney(last.totalMinor, currency)} on ${formatFullDate(last.date)}`;

  return (
    <div>
      <div className="rounded-2xl bg-surface px-3 pt-3 pb-2">
        <svg
          viewBox={`0 0 ${WIDTH} ${top + plotHeight + 30}`}
          role="img"
          aria-labelledby={titleId}
          className="block h-auto w-full"
        >
          <title id={titleId}>{title}</title>
          <text x={0} y={12} className="num fill-ink/65 text-[11px]">
            {formatMoney(high, currency)}
          </text>
          <line x1={0} x2={WIDTH} y1={top} y2={top} className="stroke-caspian/15" strokeWidth={1} />
          <line
            x1={0}
            x2={WIDTH}
            y1={top + plotHeight}
            y2={top + plotHeight}
            className="stroke-caspian/15"
            strokeWidth={1}
          />
          <text x={0} y={top + plotHeight + 14} className="num fill-ink/65 text-[11px]">
            {formatMoney(low, currency)}
          </text>
          <g transform={`translate(${padX} ${top})`}>
            <path
              data-line=""
              d={d}
              fill="none"
              className="stroke-caspian"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <circle cx={end[0]} cy={end[1]} r={4} fill="#0E3B43" stroke={SURFACE} strokeWidth={2} />
          </g>
          <text x={0} y={top + plotHeight + 28} className="fill-ink/65 text-[11px]">
            {formatFullDate(first.date)}
          </text>
          <text
            x={WIDTH}
            y={top + plotHeight + 28}
            textAnchor="end"
            className="fill-ink/65 text-[11px]"
          >
            {formatFullDate(last.date)}
          </text>
        </svg>
      </div>
      <div className="sr-only">
        <table>
          <caption>Net worth by day</caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Net worth</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.date}>
                <th scope="row">{formatFullDate(point.date)}</th>
                <td>{formatMoney(point.totalMinor, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
