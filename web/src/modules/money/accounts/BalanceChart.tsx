import { formatMoney, type Currency } from '@magnetary/shared';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ChartTable } from '../../../components/ChartTable';
import { compactSigned, niceTicks } from '../../../lib/chart';
import { formatDay, formatDayHeading } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { useWidth } from '../../../lib/useWidth';
import type { DayBalance } from './activity';
import { messages } from './messages';

const HEIGHT = 190;
const PAD = { top: 10, right: 10, bottom: 26, left: 46 };

/**
 * The balance at the end of each day of the month. Pointing at the chart, or the arrow keys once it has focus, picks a
 * day; otherwise the readout is the month's last day.
 */
export function BalanceChart({ days, currency }: { days: DayBalance[]; currency: Currency }) {
  const t = useT(messages);
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const [active, setActive] = useState<number | null>(null);

  if (days.length < 2) {
    return (
      <section aria-labelledby="account-balance" className="min-w-0 rounded-[26px] bg-white p-3.5">
        <h2 id="account-balance" className="text-xs font-semibold text-ink/72">
          {t.balanceByDay}
        </h2>
        <p className="mt-2 text-sm text-ink">{t.chartNeedsDays}</p>
      </section>
    );
  }

  const lastIndex = days.length - 1;
  const labelled = [...new Set([0, Math.floor(lastIndex / 2), lastIndex])];
  const values = days.map((day) => day.balanceMinor);
  const ticks = niceTicks(Math.min(...values), Math.max(...values), 3);
  const low = ticks[0]!;
  const high = ticks.at(-1)!;
  const plotWidth = Math.max(1, width - PAD.left - PAD.right);
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const x = (index: number) => PAD.left + (index / lastIndex) * plotWidth;
  const y = (minor: number) => PAD.top + (1 - (minor - low) / (high - low || 1)) * plotHeight;

  const line = days.map((day, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(day.balanceMinor)}`).join('');
  const area = `${line}L${x(lastIndex)},${HEIGHT - PAD.bottom}L${x(0)},${HEIGHT - PAD.bottom}Z`;

  const shown = active ?? lastIndex;
  const point = days[shown]!;

  function pick(event: PointerEvent<SVGSVGElement>) {
    const at = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setActive(Math.max(0, Math.min(lastIndex, Math.round(((at - PAD.left) / plotWidth) * lastIndex))));
  }

  function step(event: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, number> = {
      ArrowLeft: Math.max(0, shown - 1),
      ArrowRight: Math.min(lastIndex, shown + 1),
      Home: 0,
      End: lastIndex,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
  }

  return (
    <section aria-labelledby="account-balance" className="min-w-0 rounded-[26px] bg-white p-3.5">
      <h2 id="account-balance" className="text-xs font-semibold text-ink/72">
        {t.balanceByDay}
      </h2>
      <div role="status" className="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-1">
        <span className="text-xs font-semibold text-ink/72">{formatDayHeading(point.day)}</span>
        <span className="inline-flex items-baseline gap-1.5 text-sm">
          <span aria-hidden="true" className="inline-block size-2.5 shrink-0 rounded-[3px] bg-teal" />
          <span className="text-ink/72">{t.balance}</span>
          <span className="num font-bold text-ink">{formatMoney(point.balanceMinor, currency)}</span>
        </span>
      </div>
      <div
        ref={box}
        tabIndex={0}
        role="group"
        aria-label={t.balanceChartLabel}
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
          {labelled.map((index) => (
            <text
              key={index}
              x={x(index)}
              y={HEIGHT - 6}
              textAnchor={index === 0 ? 'start' : index === lastIndex ? 'end' : 'middle'}
              className="fill-ink/60 text-[11px]"
            >
              {formatDay(days[index]!.day)}
            </text>
          ))}
          <path d={area} className="fill-teal/8" />
          <path
            d={line}
            fill="none"
            strokeWidth={2}
            className="stroke-teal"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {active !== null && (
            <line
              x1={x(shown)}
              x2={x(shown)}
              y1={PAD.top}
              y2={HEIGHT - PAD.bottom}
              className="stroke-ink/25"
              strokeWidth={1}
            />
          )}
          <circle cx={x(shown)} cy={y(point.balanceMinor)} r={4.5} className="fill-teal stroke-white" strokeWidth={2} />
        </svg>
      </div>
      <ChartTable
        caption={t.balanceCaption}
        head={t.tableHead}
        rows={days.map((day) => [formatDayHeading(day.day), formatMoney(day.balanceMinor, currency)])}
      />
    </section>
  );
}
