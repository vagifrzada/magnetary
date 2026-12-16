import { formatMoney, lastDayOfMonth, monthsBack, type AnalyticsView } from '@magnetary/shared';
import { ChartTable } from '../../../components/ChartTable';
import { RollingNumber } from '../../../components/RollingNumber';
import { TileFrame } from '../../../components/Tile';
import { formatDay, formatMonthName, formatMonthYear } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { spendingHref } from '../spendingLinks';
import { PaceLines } from './PaceLines';
import { messages } from './messages';
import { comparisonLabel } from './text';

/** The figure steps down a size past this many characters, so `$1,234,567.89` stays inside the tile. */
const LONG_FIGURE = 11;
const NO_VALUE = '—';

/** This month's running total against last month's, and where the month is heading. */
export function PaceChart({ data }: { data: AnalyticsView }) {
  const t = useT(messages);
  const { month, currency, state, pace } = data;
  const name = formatMonthName(month);
  const lastName = formatMonthName(monthsBack(month, 2)[0]!);
  const daysInMonth = lastDayOfMonth(month);
  const compared = comparisonLabel(pace.spentMinor, pace.lastMonthToDateMinor, pace.comparedTo);
  const days = Math.max(daysInMonth, pace.lastMonth.length);
  const amountOn = (series: number[], day: number) => {
    const minor = series[day - 1];
    return minor === undefined ? NO_VALUE : formatMoney(minor, currency);
  };

  return (
    <TileFrame title={state === 'current' ? t.spentSoFar : t.spentIn(name)} tone="teal">
      <RollingNumber
        minor={pace.spentMinor}
        currency={currency}
        className={`mt-1 block leading-none font-extrabold tracking-[-0.02em] ${
          formatMoney(pace.spentMinor, currency).length <= LONG_FIGURE ? 'text-[40px]' : 'text-[32px]'
        }`}
      />
      {compared !== null && (
        <p className="mt-3">
          <span className="inline-block rounded-full bg-mint px-2.5 py-1 text-xs font-bold text-teal">{compared}</span>
        </p>
      )}
      <PaceLines
        thisMonth={pace.thisMonth}
        lastMonth={pace.lastMonth}
        daysInMonth={daysInMonth}
        projectedMinor={pace.spentMinor > 0 ? pace.projectedMinor : null}
        tone="dark"
        dayLink={(day) => {
          const date = `${month}-${String(day).padStart(2, '0')}`;
          return {
            href: spendingHref({ month, day: date }),
            label: t.openSpendingOn(formatDay(date)),
          };
        }}
      />
      <ul aria-label={t.legend} className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/75">
        <LegendItem label={name} swatch="stroke-butter" />
        <LegendItem label={lastName} swatch="stroke-mint" dashed />
      </ul>
      {state === 'current' && pace.projectedMinor !== null && pace.spentMinor > 0 && (
        <p className="mt-3 text-sm">
          {t.atThisPace(
            <span className="num font-semibold">{formatMoney(pace.projectedMinor, currency)}</span>,
            formatDay(`${month}-${daysInMonth}`),
          )}
        </p>
      )}
      <ChartTable
        caption={t.paceCaption(formatMonthYear(month))}
        head={[t.day, name, lastName]}
        rows={Array.from({ length: days }, (_, i) => [
          String(i + 1),
          amountOn(pace.thisMonth, i + 1),
          amountOn(pace.lastMonth, i + 1),
        ])}
      />
    </TileFrame>
  );
}

function LegendItem({ label, swatch, dashed = false }: { label: string; swatch: string; dashed?: boolean }) {
  return (
    <li className="flex items-center gap-1.5">
      <svg aria-hidden="true" viewBox="0 0 16 4" className="h-1 w-4">
        <line
          x1="1"
          x2="15"
          y1="2"
          y2="2"
          className={swatch}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={dashed ? '3 3' : undefined}
        />
      </svg>
      {label}
    </li>
  );
}
