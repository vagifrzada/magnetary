import type { ChecklistStatsView, HabitCellState, HabitStats } from '@magnetary/shared';
import { ChartTable } from '../../../components/ChartTable';
import { TileFrame } from '../../../components/Tile';
import { formatDay } from '../../../lib/format';
import { formatPeriod } from '../../../lib/periodLabel';
import { useT } from '../../../lib/i18n';
import { clockTime, habitCellClass, LEVEL_FILL, level, percent } from './format';
import { messages } from './messages';

const LEGEND: readonly HabitCellState[] = ['done', 'partial', 'rest', 'miss', 'pending'];

/** Every habit (template item) of the period: a cell per day (per week in a year), its done rate and streaks. */
export function HabitGrid({ data }: { data: ChecklistStatsView }) {
  const t = useT(messages);
  const groups: { id: string; name: string; habits: HabitStats[] }[] = [];
  for (const habit of data.habits) {
    const last = groups.at(-1);
    if (last?.id === habit.templateId) last.habits.push(habit);
    else groups.push({ id: habit.templateId, name: habit.templateName, habits: [habit] });
  }

  return (
    <TileFrame title={t.habits} titleStyle="heading">
      {data.habits.length === 0 ? (
        <p className="mt-2 text-sm">{t.noHabits}</p>
      ) : (
        <>
          <div className="mt-2 flex flex-col gap-4">
            {groups.map((group) => (
              <div key={group.id}>
                {groups.length > 1 && <h3 className="mt-1 text-xs font-semibold text-ink/72">{group.name}</h3>}
                <ul className="flex flex-col divide-y divide-ink/8">
                  {group.habits.map((habit) => (
                    <HabitRow key={habit.templateItemId} habit={habit} data={data} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <Legend year={data.kind === 'year'} />
          <ChartTable
            caption={t.habitsCaption(formatPeriod(data.kind, data.period))}
            head={[t.habit, t.rate, t.current, t.best, t.usualTime, data.kind === 'year' ? t.week : t.day]}
            rows={data.habits.map((habit) => [
              habit.text,
              habit.doneRate === null ? '–' : percent(habit.doneRate),
              String(habit.currentStreak),
              String(habit.bestStreak),
              habit.usualMinute === null ? '–' : clockTime(habit.usualMinute),
              data.kind === 'year'
                ? habit.weeks
                    .filter((week) => week.rate !== null)
                    .map((week) => `${week.week}: ${percent(week.rate!)}`)
                    .join('; ')
                : habit.days
                    .filter((day) => day.state !== 'none')
                    .map((day) => `${formatDay(day.date)}: ${t.state[day.state]}`)
                    .join('; '),
            ])}
          />
        </>
      )}
    </TileFrame>
  );
}

function HabitRow({ habit, data }: { habit: HabitStats; data: ChecklistStatsView }) {
  const t = useT(messages);
  const week = data.kind === 'week';
  const cell = week ? 'size-8 rounded-lg' : 'size-3.5 rounded-[4px]';

  return (
    <li className="flex flex-col gap-2 py-3 lg:grid lg:grid-cols-[minmax(9rem,13rem)_1fr_4rem_9.5rem] lg:items-center lg:gap-4">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-ink">{habit.text}</p>
        {habit.usualMinute !== null && (
          <p className="num num-public text-xs text-ink/72">{t.usually(clockTime(habit.usualMinute))}</p>
        )}
      </div>
      <div aria-hidden="true" className={`flex flex-wrap ${week ? 'gap-1.5' : data.kind === 'year' ? 'gap-[3px]' : 'gap-1'}`}>
        {data.kind === 'year'
          ? habit.weeks.map((w) => (
              <span
                key={w.week}
                title={w.rate === null ? w.week : `${w.week}: ${percent(w.rate)}`}
                className={`size-2.5 rounded-[3px] ${w.rate === null ? 'bg-ink/4' : LEVEL_FILL[level(w.rate)]}`}
              />
            ))
          : habit.days.map((day) => (
              <span
                key={day.date}
                title={`${formatDay(day.date)}: ${t.state[day.state]}`}
                className={`${cell} ${habitCellClass(day.state, day.credit)}`}
              />
            ))}
      </div>
      <p className="num num-public text-lg leading-none font-extrabold text-ink lg:text-right">
        {habit.doneRate === null ? '–' : percent(habit.doneRate)}
        <span className="sr-only"> {t.doneRate}</span>
      </p>
      <p
        className="num num-public text-sm text-ink/72 lg:text-right"
        aria-label={t.streakAria(habit.currentStreak, habit.bestStreak)}
      >
        {t.streak(habit.currentStreak, habit.bestStreak)}
      </p>
    </li>
  );
}

function Legend({ year }: { year: boolean }) {
  const t = useT(messages);
  return (
    <div aria-hidden="true" className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink/72">
      {year
        ? ([0, 1, 2, 3, 4] as const).map((step) => (
            <span key={step} className="flex items-center gap-1.5">
              <span className={`size-2.5 rounded-[3px] ${LEVEL_FILL[step]}`} />
              {step === 0 ? '0%' : step === 4 ? '100%' : null}
            </span>
          ))
        : LEGEND.map((state) => (
            <span key={state} className="flex items-center gap-1.5">
              <span className={`size-3 rounded-[4px] ${habitCellClass(state, 0.5)}`} />
              {t.state[state]}
            </span>
          ))}
    </div>
  );
}
