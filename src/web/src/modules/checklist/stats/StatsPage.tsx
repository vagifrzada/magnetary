import { isPeriodKey, nextPeriod, periodKey, previousPeriod, type ChecklistStatsView } from '@magnetary/shared';
import { useId } from 'react';
import { useSearchParams } from 'react-router';
import { PAGE_TITLE_CLASS } from '../../../components/formControls';
import { LoadError, SkeletonRows } from '../../../components/parts';
import { PeriodSwitcher } from '../../../components/PeriodSwitcher';
import { PeriodTabs } from '../../../components/PeriodTabs';
import { TileFrame } from '../../../components/Tile';
import { formatPeriod, relativePeriod, type WeekMonthYear } from '../../../lib/periodLabel';
import { useT } from '../../../lib/i18n';
import { useToday } from '../../../lib/useToday';
import { useChecklistStats } from '../hooks';
import { DayHeatmap } from './DayHeatmap';
import { percent, signedPoints, weekdayName } from './format';
import { HabitGrid } from './HabitGrid';
import { messages } from './messages';
import { TickHours } from './TickHours';

const kindOf = (value: string | null): WeekMonthYear => (value === 'month' || value === 'year' ? value : 'week');

/**
 * How the checklist went in a week, a month or a year: habits, day scores and tick times. The address is
 * `?tab=month|year&period=<key>`, as on Goals: no tab means the week, and a missing or invalid period the current one.
 */
export function StatsPage() {
  const t = useT(messages);
  const [params, setParams] = useSearchParams();
  const today = useToday().date;
  const kind = kindOf(params.get('tab'));
  const requested = params.get('period');
  const period = requested !== null && isPeriodKey(kind, requested) ? requested : periodKey(kind, today);
  const baseId = useId();
  const stats = useChecklistStats(kind, period);

  function go(nextKind: WeekMonthYear, nextKey: string) {
    const next = new URLSearchParams();
    if (nextKind !== 'week') next.set('tab', nextKind);
    if (nextKey !== periodKey(nextKind, today)) next.set('period', nextKey);
    setParams(next);
  }

  const relative = relativePeriod(kind, period, today);

  return (
    <div className="flex flex-col gap-5">
      <h1 className={PAGE_TITLE_CLASS}>{t.title}</h1>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodTabs
          value={kind}
          labels={t.tabs}
          label={t.statsPeriod}
          idBase={baseId}
          onSelect={(next) => go(next, periodKey(next, today))}
        />
        <PeriodSwitcher
          previousLabel={t.previous[kind]}
          nextLabel={t.next[kind]}
          onPrevious={() => go(kind, previousPeriod(kind, period))}
          onNext={() => go(kind, nextPeriod(kind, period))}
          label={
            <h2>
              {formatPeriod(kind, period)}
              {relative && <span className="block text-sm font-medium text-ink/72">{relative}</span>}
            </h2>
          }
        />
      </div>
      <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-${kind}`} className="flex flex-col gap-2.5">
        {stats.isPending ? (
          <TileFrame title={t.habits} titleStyle="heading" busy>
            <SkeletonRows count={4} />
          </TileFrame>
        ) : stats.isError ? (
          <TileFrame title={t.habits} titleStyle="heading">
            <LoadError message={t.loadError} onRetry={() => void stats.refetch()} retrying={stats.isFetching} />
          </TileFrame>
        ) : (
          <>
            <Summary data={stats.data} />
            <HabitGrid data={stats.data} />
            <div className="grid gap-2.5 lg:grid-cols-2">
              <DayHeatmap data={stats.data} />
              <TickHours data={stats.data} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Summary({ data }: { data: ChecklistStatsView }) {
  const t = useT(messages);
  const { average, previousAverage, perfectDays, bestWeekday, worstWeekday, longestStreak } = data.summary;
  const figure = 'num num-public mt-1 text-[26px] leading-tight font-extrabold';

  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      <TileFrame title={t.dayScore} tone="butter">
        <p className={figure}>{average === null ? '–' : percent(average)}</p>
        <p className="num num-public text-sm">
          {average === null
            ? t.noScoreYet
            : previousAverage === null
              ? '\u00a0'
              : `${t.points(signedPoints(average - previousAverage))} ${t.vsPrevious[data.kind]}`}
        </p>
      </TileFrame>
      <TileFrame title={t.perfectDays}>
        <p className={figure}>{perfectDays}</p>
        <p className="text-sm text-ink/72">{t.everythingDone}</p>
      </TileFrame>
      <TileFrame title={t.bestDay}>
        <p className={`${figure} truncate`}>{bestWeekday === null ? '–' : weekdayName(bestWeekday)}</p>
        <p className="text-sm text-ink/72">
          {worstWeekday === null ? t.notEnoughDays : t.worstDay(weekdayName(worstWeekday))}
        </p>
      </TileFrame>
      <TileFrame title={t.longestStreak}>
        <p className={figure}>{t.days(longestStreak)}</p>
        <p className="text-sm text-ink/72">{t.keepGoing}</p>
      </TileFrame>
    </div>
  );
}
