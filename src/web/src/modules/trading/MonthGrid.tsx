import { addDays, monthOf, type TradingDay, type TradingMonthView, type TradingWeek } from '@magnetary/shared';
import { Fragment } from 'react';
import { TileFrame } from '../../components/Tile';
import { formatDay, formatMonthYear, formatSignedMoney } from '../../lib/format';
import { useT } from '../../lib/i18n';
import { amountTone, cellAmount, dayFill, tinyAmount } from './format';
import { messages } from './messages';

type MonthGridProps = {
  data: TradingMonthView;
  today: string;
  selected: string;
  onSelect: (date: string) => void;
};

const COLUMNS = 'grid-cols-7 sm:grid-cols-[repeat(7,minmax(0,1fr))_minmax(0,0.85fr)]';
const CELL = 'flex min-h-14 min-w-0 flex-col rounded-xl p-1.5 text-left sm:min-h-22 sm:rounded-2xl sm:p-2.5';

/** The month, Monday first: each day in green or red by what it came to, and each week's total at its end. */
export function MonthGrid({ data, today, selected, onSelect }: MonthGridProps) {
  const t = useT(messages);
  const byDate = new Map(data.days.map((day) => [day.date, day]));
  const noted = new Set(data.notes.map((note) => note.date));
  const largest = Math.max(0, ...data.days.map((day) => Math.abs(day.netMinor)));

  return (
    <TileFrame title={formatMonthYear(data.month)} hideTitle>
      <div className={`grid gap-1 sm:gap-1.5 ${COLUMNS}`}>
        {t.weekdays.map((name) => (
          <span key={name} aria-hidden="true" className="pb-1 text-center text-xs font-semibold text-ink/72">
            {name}
          </span>
        ))}
        <span aria-hidden="true" className="hidden pb-1 text-right text-xs font-semibold text-ink/72 sm:block">
          {t.week}
        </span>
        {data.weeks.map((week) => (
          <Fragment key={week.start}>
            {Array.from({ length: 7 }, (_, index) => {
              const date = addDays(week.start, index);
              if (monthOf(date) !== data.month) return <span key={date} aria-hidden="true" />;
              if (date > today) {
                return (
                  <span key={date} aria-hidden="true" className={`${CELL} border border-dashed border-ink/15`}>
                    <DayNumber date={date} today={today} />
                  </span>
                );
              }
              return (
                <DayCell
                  key={date}
                  date={date}
                  day={byDate.get(date)}
                  data={data}
                  today={today}
                  largest={largest}
                  noted={noted.has(date)}
                  selected={date === selected}
                  onSelect={onSelect}
                />
              );
            })}
            <WeekTotal week={week} data={data} />
          </Fragment>
        ))}
      </div>
    </TileFrame>
  );
}

function DayNumber({ date, today }: { date: string; today: string }) {
  return (
    <span
      className={`num num-public text-xs font-semibold ${
        date === today ? '-my-0.5 -ml-0.5 rounded-full bg-ink px-1.5 py-0.5 text-white' : 'text-ink/72'
      }`}
    >
      {Number(date.slice(8))}
    </span>
  );
}

type DayCellProps = Omit<MonthGridProps, 'selected'> & {
  date: string;
  day: TradingDay | undefined;
  largest: number;
  noted: boolean;
  selected: boolean;
};

function DayCell({ date, day, data, today, largest, noted, selected, onSelect }: DayCellProps) {
  const t = useT(messages);
  const { currency } = data;
  const label = [
    day === undefined
      ? t.noResultsOn(formatDay(date))
      : t.dayLabel(formatDay(date), formatSignedMoney(day.netMinor, currency), t.results(day.results)),
    ...(day?.overLimit ? [t.pastLimit] : []),
    ...(noted ? [t.hasNote] : []),
  ].join('. ');

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      onClick={() => onSelect(date)}
      className={`${CELL} outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal ${
        day === undefined ? 'bg-ink/4' : dayFill(day.netMinor, largest)
      } ${selected ? 'ring-2 ring-ink' : ''}`}
    >
      <span className="flex w-full items-center justify-between gap-1">
        <DayNumber date={date} today={today} />
        <span className="flex items-center gap-1 text-ink/72">
          {day?.overLimit && (
            <svg viewBox="0 0 12 12" className="size-3" fill="currentColor">
              <path
                d="M3.8 0h4.4L12 3.8v4.4L8.2 12H3.8L0 8.2V3.8zM5.2 2.6v4h1.6v-4zm0 5.2v1.6h1.6V7.8z"
                fillRule="evenodd"
              />
            </svg>
          )}
          {noted && <span className="size-1.5 rounded-full bg-ink/60" />}
        </span>
      </span>
      {day !== undefined && (
        <span className="mt-auto w-full text-ink">
          <span className="num block truncate text-[11px] font-bold sm:hidden">{tinyAmount(day.netMinor)}</span>
          <span className="num hidden truncate text-base leading-tight font-bold sm:block">
            {cellAmount(day.netMinor, currency)}
          </span>
          <span className="num num-public hidden truncate text-xs text-ink/72 sm:block">{t.results(day.results)}</span>
        </span>
      )}
    </button>
  );
}

function WeekTotal({ week, data }: { week: TradingWeek; data: TradingMonthView }) {
  const t = useT(messages);
  if (week.days === 0) return <span aria-hidden="true" className="hidden sm:block" />;
  const amount = formatSignedMoney(week.netMinor, data.currency);
  return (
    <span className="hidden min-w-0 flex-col items-end justify-center sm:flex" title={amount}>
      <span className="sr-only">{t.weekOf(formatDay(week.start), amount)}</span>
      <span aria-hidden="true" className={`num max-w-full truncate text-sm font-bold ${amountTone(week.netMinor)}`}>
        {cellAmount(week.netMinor, data.currency)}
      </span>
      <span aria-hidden="true" className="num num-public text-xs text-ink/72">
        {t.days(week.days)}
      </span>
    </span>
  );
}
