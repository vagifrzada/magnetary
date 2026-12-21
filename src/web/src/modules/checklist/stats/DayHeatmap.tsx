import { isoWeekday, type ChecklistStatsView, type DayScore } from '@magnetary/shared';
import { ChartTable } from '../../../components/ChartTable';
import { TileFrame } from '../../../components/Tile';
import { formatDay } from '../../../lib/format';
import { formatPeriod } from '../../../lib/periodLabel';
import { useT } from '../../../lib/i18n';
import { LEVEL_FILL, level, percent } from './format';
import { messages } from './messages';

/** A day's fill: teal by its score, a faint ring when nothing was on the list, dashed while still to come. */
function dayClass(day: DayScore, today: string, year: boolean): string {
  const fill =
    day.date > today
      ? year
        ? 'bg-ink/4'
        : 'border-[1.5px] border-dashed border-ink/20 text-ink/72'
      : day.score === null
        ? 'ring-1 ring-inset ring-ink/15 text-ink/72'
        : `${LEVEL_FILL[level(day.score)]} ${level(day.score) >= 3 ? 'text-white' : 'text-ink'}`;
  return `${fill} ${day.inProgress ? 'outline-2 outline-offset-1 outline-ink' : ''}`;
}

/** The period's day scores: a row of seven for a week, a calendar for a month, a 53 × 7 grid for a year. */
export function DayHeatmap({ data }: { data: ChecklistStatsView }) {
  const t = useT(messages);
  const { days, today, kind } = data;
  const blanks = days.length > 0 ? isoWeekday(days[0]!.date) - 1 : 0;
  const titleOf = (day: DayScore) =>
    `${formatDay(day.date)}: ${day.score === null ? t.noScore : percent(day.score)}${day.inProgress ? ` (${t.inProgress})` : ''}`;

  return (
    <TileFrame title={t.dayScoreTitle} titleStyle="heading">
      <p className="mt-1 text-sm">{t.dayScoreLine}</p>
      {kind === 'year' ? (
        <div className="mt-3 overflow-x-auto pb-1">
          <div aria-hidden="true" className="grid w-max grid-flow-col grid-rows-7 gap-[3px]">
            {Array.from({ length: blanks }, (_, index) => (
              <span key={`blank-${index}`} className="size-2.5" />
            ))}
            {days.map((day) => (
              <span key={day.date} title={titleOf(day)} className={`size-2.5 rounded-[3px] ${dayClass(day, today, true)}`} />
            ))}
          </div>
        </div>
      ) : (
        <div aria-hidden="true" className="mt-3 grid max-w-md grid-cols-7 gap-[5px] text-center text-[11px]">
          {t.weekdayLetters.map((letter, index) => (
            <span key={index} className="font-semibold text-ink/72">
              {letter}
            </span>
          ))}
          {Array.from({ length: blanks }, (_, index) => (
            <span key={`blank-${index}`} />
          ))}
          {days.map((day) => (
            <span key={day.date} className="flex flex-col items-center gap-1">
              <span
                title={titleOf(day)}
                className={`num num-public grid aspect-square w-full place-items-center rounded-lg font-semibold ${dayClass(day, today, false)}`}
              >
                {Number(day.date.slice(8))}
              </span>
              {kind === 'week' && (
                <span className="num num-public text-[11px] text-ink/72">
                  {day.score === null ? '–' : percent(day.score)}
                </span>
              )}
            </span>
          ))}
        </div>
      )}
      <ChartTable
        caption={t.dayCaption(formatPeriod(kind, data.period))}
        head={[t.day, t.score]}
        rows={days
          .filter((day) => day.date <= today)
          .map((day) => [
            formatDay(day.date),
            day.score === null ? t.noScore : `${percent(day.score)}${day.inProgress ? ` (${t.inProgress})` : ''}`,
          ])}
      />
    </TileFrame>
  );
}
