import { formatMoney, isoWeekday, lastDayOfMonth, type DisplayCurrency, type TransactionView } from '@magnetary/shared';
import { formatDay, formatDayHeading } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { messages } from '../messages';
import { barScale, total } from './amounts';

type DayBarsProps = {
  month: string;
  /** The month's rows the bars stand for: what the bills or everyday choice leaves. */
  rows: TransactionView[];
  /** Whether a row is in the chosen category; null without one. Its share of each bar is lit. */
  inCategory: ((row: TransactionView) => boolean) | null;
  day: string | null;
  currency: DisplayCurrency;
  onPick: (day: string | null) => void;
};

/** The month as one bar a day, weeks set apart, on a teal tile. A tap keeps that day; another tap brings all back. */
export function DayBars({ month, rows, inCategory, day, currency, onPick }: DayBarsProps) {
  const t = useT(messages);
  const count = lastDayOfMonth(month);
  const days = Array.from({ length: count }, (_, index) => {
    const date = `${month}-${String(index + 1).padStart(2, '0')}`;
    const dayRows = rows.filter((row) => row.date === date);
    return {
      date,
      minor: total(dayRows) ?? 0,
      litMinor: inCategory === null ? null : (total(dayRows.filter(inCategory)) ?? 0),
    };
  });
  const { full, cut } = barScale(days.map(({ minor }) => minor));

  return (
    <div role="group" aria-label={t.spendingByDay} className="flex h-44 min-w-0 items-stretch pt-6">
      {days.map(({ date, minor, litMinor }, index) => {
        const chosen = day === date;
        const monday = isoWeekday(date) === 1;
        const week = monday && index > 0 ? 'ml-1 sm:ml-2' : '';
        const label = (
          <span
            aria-hidden="true"
            className={`num num-public mt-1.5 grid h-4 place-items-center rounded-full text-[10px] ${
              chosen ? 'bg-white font-bold text-teal' : 'text-white/75'
            }`}
          >
            {index === 0 || monday || chosen ? index + 1 : ''}
          </span>
        );

        if (minor === 0) {
          return (
            <span key={date} className={`flex min-w-0 flex-1 flex-col justify-end px-px sm:px-0.5 ${week}`}>
              <span aria-hidden="true" className="h-[3px] rounded-full bg-white/20" />
              {label}
            </span>
          );
        }

        const amount = formatMoney(minor, currency);
        const isCut = cut === index;
        // The label of a day near either end is set inwards, so it stays inside the tile.
        const side = index < 4 ? 'left-0' : index > count - 5 ? 'right-0' : 'left-1/2 -translate-x-1/2';
        const faded = day !== null && !chosen;
        return (
          <button
            key={date}
            type="button"
            aria-pressed={chosen}
            aria-label={`${formatDayHeading(date)}, ${amount}`}
            onClick={() => onPick(chosen ? null : date)}
            className={`group/day flex min-w-0 flex-1 flex-col rounded-lg px-px outline-offset-1 focus-visible:outline-2 focus-visible:outline-white sm:px-0.5 ${week}`}
          >
            <span className="flex min-h-0 flex-1 items-end">
              <span
                className="relative block min-h-1 w-full transition-[height] duration-200"
                style={{ height: `${Math.min(1, minor / full) * 100}%` }}
              >
                {isCut && (
                  <span
                    className={`num absolute bottom-full mb-1 text-[11px] font-semibold whitespace-nowrap text-white group-hover/day:hidden group-focus-visible/day:hidden ${side}`}
                  >
                    {amount}
                  </span>
                )}
                <span
                  className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden rounded-lg bg-white px-2 py-1 text-xs whitespace-nowrap text-ink group-hover/day:block group-focus-visible/day:block ${side}`}
                >
                  {formatDay(date)} <span className="num font-bold">{amount}</span>
                </span>
                <span className="absolute inset-0 overflow-hidden rounded-[5px]">
                  <span
                    className={`absolute inset-0 transition-colors duration-200 ${
                      litMinor !== null || faded ? 'bg-white/20' : 'bg-butter'
                    }`}
                  />
                  {litMinor !== null && (
                    <span
                      className={`absolute inset-x-0 bottom-0 rounded-[5px] transition-[height] duration-200 ${faded ? 'bg-butter/50' : 'bg-butter'}`}
                      style={{ height: `${(litMinor / minor) * 100}%` }}
                    />
                  )}
                  {/* The gap that says this bar goes on past the top. */}
                  {isCut && <span className="absolute -inset-x-1 top-1/4 h-[5px] -rotate-12 bg-teal" />}
                </span>
              </span>
            </span>
            {label}
          </button>
        );
      })}
    </div>
  );
}
