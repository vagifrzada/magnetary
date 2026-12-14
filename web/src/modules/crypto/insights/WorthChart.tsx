import { formatMoney, type DisplayCurrency, type WorthPointView } from '@magnetary/shared';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ChartTable } from '../../../components/ChartTable';
import { compactSigned, niceTicks } from '../../../lib/chart';
import { useWidth } from '../../../lib/useWidth';
import { formatFullDay, formatMonthOfDay, formatShortDay, InsightCard, Key } from './parts';

const HEIGHT = 210;
const PAD = { top: 10, right: 10, bottom: 26, left: 46 };
const DAY_MS = 86_400_000;
/** Past this many days the axis names months rather than days. */
const LONG_SPAN_DAYS = 300;

const epochDay = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;

/**
 * What the wallet was worth at the end of each day, against what had been put in less what was taken out by then.
 * Pointing at the chart, or the arrow keys once it has focus, picks a day; otherwise the readout is today.
 */
export function WorthChart({
  points,
  currency,
  estimated,
}: {
  points: WorthPointView[];
  currency: DisplayCurrency;
  estimated: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const [active, setActive] = useState<number | null>(null);

  if (points.length < 2) {
    return (
      <InsightCard id="wallet-worth" title="Worth over time">
        <p className="mt-2 text-sm">The chart starts once the wallet has more than a day of history.</p>
      </InsightCard>
    );
  }

  const first = points[0]!;
  const last = points.at(-1)!;
  const values = points.flatMap((point) => [point.worthMinor, point.netInMinor]);
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values), 3);
  const low = ticks[0]!;
  const high = ticks.at(-1)!;
  const plotWidth = Math.max(1, width - PAD.left - PAD.right);
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const start = epochDay(first.day);
  const span = epochDay(last.day) - start || 1;
  const x = (day: string) => PAD.left + ((epochDay(day) - start) / span) * plotWidth;
  const y = (minor: number) => PAD.top + (1 - (minor - low) / (high - low || 1)) * plotHeight;
  const baseline = y(Math.max(low, 0));

  const worthLine = points.map((point, i) => `${i === 0 ? 'M' : 'L'}${x(point.day)},${y(point.worthMinor)}`).join('');
  const worthArea = `${worthLine}L${x(last.day)},${baseline}L${x(first.day)},${baseline}Z`;
  // Net in only moves when money does, so it is drawn as steps.
  const netInLine = points
    .map((point, i) =>
      i === 0 ? `M${x(point.day)},${y(point.netInMinor)}` : `H${x(point.day)}V${y(point.netInMinor)}`,
    )
    .join('');

  const shown = active ?? points.length - 1;
  const point = points[shown]!;
  const long = span > LONG_SPAN_DAYS;
  const axisDay = long ? formatMonthOfDay : formatShortDay;
  const middle = points[Math.floor(points.length / 2)]!;

  function pick(event: PointerEvent<SVGSVGElement>) {
    const left = event.currentTarget.getBoundingClientRect().left;
    const at = event.clientX - left;
    let nearest = 0;
    points.forEach((candidate, i) => {
      if (Math.abs(x(candidate.day) - at) < Math.abs(x(points[nearest]!.day) - at)) nearest = i;
    });
    setActive(nearest);
  }

  function step(event: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, number> = {
      ArrowLeft: Math.max(0, shown - 1),
      ArrowRight: Math.min(points.length - 1, shown + 1),
      Home: 0,
      End: points.length - 1,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
  }

  return (
    <InsightCard id="wallet-worth" title="Worth over time">
      <div role="status" className="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-1">
        <span className="text-xs font-semibold text-ink/72">{formatFullDay(point.day)}</span>
        <Key swatch="bg-teal" label="Worth" value={formatMoney(point.worthMinor, currency)} />
        <Key swatch="bg-blush-deep" label="Net in" value={formatMoney(point.netInMinor, currency)} />
      </div>
      <div
        ref={box}
        tabIndex={0}
        role="group"
        aria-label="Worth over time. Use the arrow keys to move between days."
        onKeyDown={step}
        onBlur={() => setActive(null)}
        className="mt-2 rounded-xl outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
      >
        <svg
          aria-hidden="true"
          width={width}
          height={HEIGHT}
          className="block touch-pan-y"
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={() => setActive(null)}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(tick)}
                y2={y(tick)}
                className={tick === 0 ? 'stroke-ink/25' : 'stroke-ink/8'}
                strokeWidth={1}
              />
              <text x={PAD.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="num fill-ink/60 text-[11px]">
                {compactSigned(tick)}
              </text>
            </g>
          ))}
          {[first, middle, last].map((tickPoint, i) => (
            <text
              key={tickPoint.day + i}
              x={x(tickPoint.day)}
              y={HEIGHT - 6}
              textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}
              className="fill-ink/60 text-[11px]"
            >
              {axisDay(tickPoint.day)}
            </text>
          ))}
          <path d={worthArea} className="fill-teal/8" />
          <path d={netInLine} fill="none" strokeWidth={2} className="stroke-blush-deep" strokeLinejoin="round" />
          <path
            d={worthLine}
            fill="none"
            strokeWidth={2}
            className="stroke-teal"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {active !== null && (
            <line
              x1={x(point.day)}
              x2={x(point.day)}
              y1={PAD.top}
              y2={HEIGHT - PAD.bottom}
              className="stroke-ink/25"
              strokeWidth={1}
            />
          )}
          <circle
            cx={x(point.day)}
            cy={y(point.netInMinor)}
            r={4}
            className="fill-blush-deep stroke-white"
            strokeWidth={2}
          />
          <circle
            cx={x(point.day)}
            cy={y(point.worthMinor)}
            r={4.5}
            className="fill-teal stroke-white"
            strokeWidth={2}
          />
        </svg>
      </div>
      {estimated && (
        <p className="mt-1 text-xs text-ink/60">
          On days a token had no market price, the price at its nearest transfer stands in.
        </p>
      )}
      <ChartTable
        caption="Worth and net in at the end of each day"
        head={['Day', 'Worth', 'Net in']}
        rows={points.map((row) => [
          formatFullDay(row.day),
          formatMoney(row.worthMinor, currency),
          formatMoney(row.netInMinor, currency),
        ])}
      />
    </InsightCard>
  );
}
