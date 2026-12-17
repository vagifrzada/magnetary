import { formatMoney, type AnalyticsView } from '@magnetary/shared';
import { ChartTable } from '../../../components/ChartTable';
import { TileFrame } from '../../../components/Tile';
import { formatDay, formatMonthYear } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { NEW_TAB, spendingHref } from '../spendingLinks';
import { calendarCells, type CalendarLevel } from './geometry';
import { messages } from './messages';
import { costliestSentence, nothingSpent } from './text';

/** How a day looks at each level: ink at 12, 28, 55 and 100 %, with white numbers once the fill is dark enough. */
const LEVEL: Record<CalendarLevel, string> = {
  0: 'bg-ink/6 text-ink',
  1: 'bg-ink/12 text-ink',
  2: 'bg-ink/28 text-ink dark:bg-ink/22',
  3: 'bg-ink/55 text-white',
  4: 'bg-ink text-white',
  future: 'border-[1.5px] border-dashed border-ink/25 text-ink/72',
};

/** The month as a calendar shaded by what each day cost, with the weekday that costs the most. */
export function DayByDay({ data }: { data: AnalyticsView }) {
  const t = useT(messages);
  const { month, currency, state, calendar } = data;
  const { blanks, cells } = calendarCells(month, calendar.days);
  // Only the current month has a today: its last day with data.
  const today = state === 'current' ? calendar.days.length : null;

  return (
    <TileFrame title={t.dayByDay} titleStyle="heading" tone="butter">
      <p className="mt-1 text-sm">{costliestSentence(calendar.costliest, currency) ?? nothingSpent(month, state)}</p>
      <div data-chart="calendar" className="mt-3 grid grid-cols-7 gap-[5px] text-center text-[10px]">
        {t.weekdayLetters.map((letter, index) => (
          <span key={index} aria-hidden="true" className="font-semibold text-ink/72">
            {letter}
          </span>
        ))}
        {Array.from({ length: blanks }, (_, index) => (
          <span key={`blank-${index}`} aria-hidden="true" />
        ))}
        {cells.map((cell) => {
          const className = `num num-public grid aspect-square place-items-center rounded-lg font-semibold ${LEVEL[cell.level]} ${
            cell.day === today ? 'outline-2 outline-offset-1 outline-ink' : ''
          }`;
          // A day with spending opens that day's expenses in a new tab; the others have nothing behind them.
          if (cell.level === 0 || cell.level === 'future') {
            return (
              <span key={cell.day} aria-hidden="true" data-level={cell.level} className={className}>
                {cell.day}
              </span>
            );
          }
          const date = `${month}-${String(cell.day).padStart(2, '0')}`;
          return (
            <a
              key={cell.day}
              href={spendingHref({ month, day: date })}
              {...NEW_TAB}
              aria-label={t.openSpendingOn(formatDay(date))}
              data-level={cell.level}
              className={`${className} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal`}
            >
              {cell.day}
            </a>
          );
        })}
      </div>
      <ChartTable
        caption={t.dayCaption(formatMonthYear(month))}
        head={[t.day, t.spent]}
        rows={calendar.days.map((minor, index) => [String(index + 1), formatMoney(minor, currency)])}
      />
    </TileFrame>
  );
}
