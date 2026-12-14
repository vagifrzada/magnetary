import { NEW_TAB } from '../spendingLinks';
import { paceGeometry } from './geometry';

type PaceLinesProps = {
  thisMonth: number[];
  lastMonth: number[];
  daysInMonth: number;
  projectedMinor: number | null;
  /** `light` is Home's white tile; `dark` is the teal tile of Analytics, which also draws the projection. */
  tone: 'light' | 'dark';
  /** Makes each day with spending a link (dark tone only): where it goes, and what to call it. */
  dayLink?: (day: number) => { href: string; label: string };
};

const WIDTH = 300;
/** Room above and below, so a stroke at the top or the bottom stays inside the drawing. */
const PAD = 3;

/** The box's height and the stroke width of this month's line and of last month's. */
const STYLE = {
  light: { height: 48, line: 2.5, lastMonth: 2 },
  dark: { height: 120, line: 3, lastMonth: 2.5 },
};

/** This month's running total over last month's, drawn in the same box so the two compare by eye. */
export function PaceLines({ thisMonth, lastMonth, daysInMonth, projectedMinor, tone, dayLink }: PaceLinesProps) {
  const dark = tone === 'dark';
  const { height, line, lastMonth: lastMonthWidth } = STYLE[tone];
  const lines = paceGeometry(
    { thisMonth, lastMonth, daysInMonth, projectedMinor: dark ? projectedMinor : null },
    { width: WIDTH, height: height - 2 * PAD },
  );
  const stroke = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  // The days of the common axis, so a day's column is centered on its point on the line.
  const days = Math.max(daysInMonth, lastMonth.length);
  const step = days > 1 ? WIDTH / (days - 1) : WIDTH;
  const spendingDays =
    dark && dayLink ? thisMonth.flatMap((total, i) => (total > (thisMonth[i - 1] ?? 0) ? [i + 1] : [])) : [];

  return (
    <svg
      data-pace=""
      aria-hidden={spendingDays.length > 0 ? undefined : 'true'}
      viewBox={`0 0 ${WIDTH} ${height}`}
      // Home's tile stretches the line to its box; the big chart keeps its proportions, so its dot stays round.
      preserveAspectRatio={dark ? undefined : 'none'}
      className={dark ? 'mt-4 block h-auto w-full overflow-visible' : 'mt-3 h-12 w-full'}
    >
      <g transform={`translate(0 ${PAD})`}>
        <polyline
          points={lines.lastMonth}
          className={dark ? 'stroke-mint' : 'stroke-ink/30'}
          strokeWidth={lastMonthWidth}
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
          {...stroke}
        />
        <polyline
          points={lines.thisMonth}
          className={dark ? 'stroke-butter' : 'stroke-teal'}
          strokeWidth={line}
          vectorEffect="non-scaling-stroke"
          {...stroke}
        />
        {lines.projection !== null && (
          <polyline
            points={lines.projection}
            className="stroke-butter/55"
            strokeWidth={line}
            strokeDasharray="1 6"
            vectorEffect="non-scaling-stroke"
            {...stroke}
          />
        )}
        {dark && lines.last !== null && <circle cx={lines.last.x} cy={lines.last.y} r={4.5} className="fill-butter" />}
        {spendingDays.map((day) => {
          const { href, label } = dayLink!(day);
          const x = Math.round((day - 1) * step);
          return (
            <a key={day} href={href} {...NEW_TAB} aria-label={label} className="group/day outline-none">
              <rect x={x - step / 2} y={-PAD} width={step} height={height} className="fill-transparent" />
              <line
                x1={x}
                x2={x}
                y1={-PAD}
                y2={height - PAD}
                strokeWidth={2}
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                className="stroke-white opacity-0 group-hover/day:opacity-70 group-focus-visible/day:opacity-70"
              />
            </a>
          );
        })}
      </g>
    </svg>
  );
}
