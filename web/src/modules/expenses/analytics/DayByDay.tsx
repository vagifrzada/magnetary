import { formatMoney, type AnalyticsView } from '@magnetary/shared';
import { ChartTable } from '../../../components/ChartTable';
import { TileFrame } from '../../../components/Tile';
import { formatMonthYear } from '../../../lib/format';
import { calendarCells, type CalendarLevel } from './geometry';
import { costliestSentence, nothingSpent } from './text';

/** How a day looks at each level: ink at 12, 28, 55 and 100 %, with white numbers once the fill is dark enough. */
const LEVEL: Record<CalendarLevel, string> = {
  0: 'bg-ink/6 text-ink',
  1: 'bg-ink/12 text-ink',
  2: 'bg-ink/28 text-ink',
  3: 'bg-ink/55 text-white',
  4: 'bg-ink text-white',
  future: 'border-[1.5px] border-dashed border-ink/25 text-ink/72',
};

/** The month as a calendar shaded by what each day cost, with the weekday that costs the most. */
export function DayByDay({ data }: { data: AnalyticsView }) {
  const { month, currency, state, calendar } = data;
  const { blanks, cells } = calendarCells(month, calendar.days);
  // Only the current month has a today: its last day with data.
  const today = state === 'current' ? calendar.days.length : null;

  return (
    <TileFrame title="Day by day" titleStyle="heading" tone="butter">
      <p className="mt-1 text-sm">{costliestSentence(calendar.costliest, currency) ?? nothingSpent(month, state)}</p>
      <div data-chart="calendar" aria-hidden="true" className="mt-3 grid grid-cols-7 gap-[5px] text-center text-[10px]">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((letter, index) => (
          <span key={index} className="font-semibold text-ink/72">
            {letter}
          </span>
        ))}
        {Array.from({ length: blanks }, (_, index) => (
          <span key={`blank-${index}`} />
        ))}
        {cells.map((cell) => (
          <span
            key={cell.day}
            data-level={cell.level}
            className={`num num-public grid aspect-square place-items-center rounded-lg font-semibold ${LEVEL[cell.level]} ${
              cell.day === today ? 'outline-2 outline-offset-1 outline-ink' : ''
            }`}
          >
            {cell.day}
          </span>
        ))}
      </div>
      <ChartTable
        caption={`Spending by day, ${formatMonthYear(month)}`}
        head={['Day', 'Spent']}
        rows={calendar.days.map((minor, index) => [String(index + 1), formatMoney(minor, currency)])}
      />
    </TileFrame>
  );
}
