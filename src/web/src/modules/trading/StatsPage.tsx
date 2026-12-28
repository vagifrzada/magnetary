import {
  addDays,
  formatMoney,
  inYears,
  isPeriodKey,
  nextPeriod,
  periodKey,
  previousPeriod,
  TRADING_STATS_KINDS,
  type TradingSlice,
  type TradingStatsKind,
  type TradingStatsView,
} from '@magnetary/shared';
import { useId, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { ChartTable } from '../../components/ChartTable';
import { DayLineChart } from '../../components/DayLineChart';
import { LoadError, SkeletonRows } from '../../components/parts';
import { PeriodSwitcher } from '../../components/PeriodSwitcher';
import { PeriodTabs } from '../../components/PeriodTabs';
import { TileFrame } from '../../components/Tile';
import { useCurrency } from '../../lib/currency';
import {
  formatFullDate,
  formatMonthYear,
  formatShortMonth,
  formatSignedMoney,
  formatWeekday,
  formatWeekdayLong,
} from '../../lib/format';
import { useT } from '../../lib/i18n';
import { formatPeriod, relativePeriod } from '../../lib/periodLabel';
import { useToday } from '../../lib/useToday';
import { amountTone, share } from './format';
import { useTradingStats } from './hooks';
import { messages } from './messages';
import { MoneyBars } from './MoneyBars';
import { TradingHeader } from './TradingHeader';

const kindOf = (value: string | null): TradingStatsKind => (value === 'year' || value === 'all' ? value : 'month');

/** How a month, a year or all of it went. The address is `?tab=year|all&period=<key>`; no tab means the month. */
export function StatsPage() {
  const t = useT(messages);
  const [params, setParams] = useSearchParams();
  const { currency } = useCurrency();
  const today = useToday().date;
  const baseId = useId();
  const kind = kindOf(params.get('tab'));
  const asked = params.get('period');
  const period =
    kind === 'all'
      ? null
      : asked !== null && isPeriodKey(kind, asked) && asked <= periodKey(kind, today)
        ? asked
        : periodKey(kind, today);
  const stats = useTradingStats(kind, period, currency);

  function go(nextKind: TradingStatsKind, key: string | null) {
    const next = new URLSearchParams();
    if (nextKind !== 'month') next.set('tab', nextKind);
    if (nextKind !== 'all' && key !== null) {
      if (!inYears(key)) return;
      if (key !== periodKey(nextKind, today)) next.set('period', key);
    }
    setParams(next);
  }

  return (
    <div className="flex flex-col gap-5">
      <TradingHeader title={t.statsTitle} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodTabs
          value={kind}
          kinds={TRADING_STATS_KINDS}
          labels={t.tabs}
          label={t.statsPeriod}
          idBase={baseId}
          onSelect={(next) => go(next, null)}
        />
        {kind !== 'all' && period !== null && (
          <PeriodSwitcher
            previousLabel={t.previous[kind]}
            nextLabel={t.next[kind]}
            onPrevious={() => go(kind, previousPeriod(kind, period))}
            onNext={() => go(kind, nextPeriod(kind, period))}
            nextDisabled={period === periodKey(kind, today)}
            label={
              <h2>
                {formatPeriod(kind, period)}
                {relativePeriod(kind, period, today) && (
                  <span className="block text-sm font-medium text-ink/72">{relativePeriod(kind, period, today)}</span>
                )}
              </h2>
            }
          />
        )}
      </div>
      <div
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-${kind}`}
        className="flex flex-col gap-2.5"
      >
        {stats.data === undefined ? (
          <TileFrame title={t.stats} titleStyle="heading" busy={stats.isPending}>
            {stats.isError ? (
              <LoadError message={t.loadError} onRetry={() => void stats.refetch()} retrying={stats.isFetching} />
            ) : (
              <SkeletonRows count={4} />
            )}
          </TileFrame>
        ) : stats.data.summary.results === 0 ? (
          <TileFrame title={t.stats} titleStyle="heading">
            <p className="mt-2 text-base">{t.noStats}</p>
          </TileFrame>
        ) : (
          <Stats data={stats.data} />
        )}
      </div>
    </div>
  );
}

function Stats({ data }: { data: TradingStatsView }) {
  const t = useT(messages);
  const { currency, curve, months, weekdays } = data;
  const name = data.kind === 'all' || data.period === null ? t.allTime : formatPeriod(data.kind, data.period);
  const signed = (minor: number) => formatSignedMoney(minor, currency);
  // A Monday to name the weekdays from.
  const weekdayDate = (weekday: number) => addDays('2026-12-14', weekday - 1);

  return (
    <>
      <Figures data={data} />
      <DayLineChart
        days={curve.map(({ date, totalMinor }) => ({ day: date, minor: totalMinor }))}
        currency={currency}
        title={t.curve}
        valueLabel={t.total}
        chartLabel={t.curveLabel}
        tooFewDays={t.curveFew}
        caption={`${t.curveCaption}, ${name}`}
        tableHead={[t.day, t.total]}
        withYear={data.kind === 'all'}
      />
      <div className="grid gap-2.5 lg:grid-cols-2">
        {months.length > 0 && (
          <div className="min-w-0 lg:col-span-2">
            <TileFrame title={t.byMonth} titleStyle="heading">
              <MoneyBars
                currency={currency}
                bars={months.map(({ month, netMinor, days }) => ({
                  key: month,
                  // Every January says which year begins, once there is more than one.
                  label:
                    data.kind === 'all' && month.endsWith('-01')
                      ? `${formatShortMonth(month)} ${month.slice(2, 4)}`
                      : formatShortMonth(month),
                  minor: netMinor,
                  empty: days === 0,
                }))}
              />
              <ChartTable
                caption={`${t.byMonth}, ${name}`}
                head={[t.month, t.profitHead]}
                rows={months.map(({ month, netMinor }) => [formatMonthYear(month), signed(netMinor)])}
              />
            </TileFrame>
          </div>
        )}
        <TileFrame title={t.byWeekday} titleStyle="heading">
          <MoneyBars
            currency={currency}
            bars={weekdays.map(({ weekday, netMinor }) => ({
              key: String(weekday),
              label: formatWeekday(weekdayDate(weekday)),
              minor: netMinor,
            }))}
          />
          <ChartTable
            caption={`${t.byWeekday}, ${name}`}
            head={[t.weekday, t.profitHead, t.greenDays]}
            rows={weekdays.map(({ weekday, netMinor, days, greenDays }) => [
              formatWeekdayLong(weekdayDate(weekday)),
              signed(netMinor),
              t.outOf(greenDays, days),
            ])}
          />
        </TileFrame>
        <Details data={data} />
        <Slices title={t.byCoin} rows={data.coins.map((coin) => ({ ...coin, name: coin.symbol }))} signed={signed} />
        <Slices
          title={t.bySide}
          rows={data.sides.map((side) => ({ ...side, name: t.side[side.side] }))}
          signed={signed}
        />
      </div>
    </>
  );
}

const FIGURE = 'num mt-1 truncate text-[26px] leading-tight font-extrabold';

function Figures({ data }: { data: TradingStatsView }) {
  const t = useT(messages);
  const { summary, currency, previousNetMinor, kind } = data;
  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      <TileFrame title={t.netProfit}>
        <p className={`${FIGURE} ${amountTone(summary.netMinor)}`}>{formatSignedMoney(summary.netMinor, currency)}</p>
        <p className="num text-sm text-ink/72">
          {kind === 'all' || previousNetMinor === null
            ? '\u00a0'
            : `${t.before[kind]} ${formatSignedMoney(previousNetMinor, currency)}`}
        </p>
      </TileFrame>
      <TileFrame title={t.winRate}>
        <p className={`${FIGURE} num-public`}>{share(summary.winRate)}</p>
        <p className="num num-public text-sm text-ink/72">{t.wonLost(summary.wins, summary.losses)}</p>
      </TileFrame>
      <TileFrame title={t.profitFactor}>
        <p className={`${FIGURE} num-public`}>
          {summary.profitFactor === null ? '–' : summary.profitFactor.toFixed(2)}
        </p>
        <p className="text-sm text-ink/72">{summary.profitFactor === null ? t.noLosses : t.profitFactorLine}</p>
      </TileFrame>
      <TileFrame title={t.averageWin}>
        <p className={FIGURE}>
          {summary.averageWinMinor === null ? '–' : formatSignedMoney(summary.averageWinMinor, currency)}
        </p>
        <p className="num text-sm text-ink/72">
          {summary.averageLossMinor === null
            ? t.noLosses
            : t.averageLoss(formatSignedMoney(summary.averageLossMinor, currency))}
        </p>
      </TileFrame>
    </div>
  );
}

function Details({ data }: { data: TradingStatsView }) {
  const t = useT(messages);
  const { summary, currency } = data;
  const dayMark = (mark: { date: string; netMinor: number } | null) =>
    mark === null ? t.none : t.dayWithAmount(formatSignedMoney(mark.netMinor, currency), formatFullDate(mark.date));
  const rows: [label: string, value: ReactNode, isMoney?: boolean][] = [
    [t.bestDay, dayMark(summary.bestDay), true],
    [t.worstDay, dayMark(summary.worstDay), true],
    [t.biggestDrop, formatMoney(data.biggestDropMinor, currency), true],
    [t.feesPaid, formatMoney(summary.feesMinor, currency), true],
    [t.greenDays, t.outOf(summary.greenDays, summary.days)],
    [t.greenRun, t.days(data.greenRun)],
    [t.redRun, t.days(data.redRun)],
    [t.overLimitDays, data.overLimitDays === 0 ? t.none : t.days(data.overLimitDays)],
  ];
  return (
    <TileFrame title={t.details} titleStyle="heading">
      <dl className="mt-2 divide-y divide-ink/8 text-sm">
        {rows.map(([label, value, isMoney]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-ink/72">{label}</dt>
            <dd className={`num text-right font-semibold ${isMoney ? '' : 'num-public'}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </TileFrame>
  );
}

type SlicesProps = { title: string; rows: (TradingSlice & { name: string })[]; signed: (minor: number) => string };

/** Results by coin or by side, best first. */
function Slices({ title, rows, signed }: SlicesProps) {
  const t = useT(messages);
  return (
    <TileFrame title={title} titleStyle="heading">
      {rows.length === 0 ? (
        <p className="mt-2 text-sm">{t.onlyWholeDays}</p>
      ) : (
        <ul className="mt-2 max-h-96 divide-y divide-ink/8 overflow-y-auto">
          {rows.map((row) => (
            <li key={row.name} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{row.name}</span>
                <span className="num num-public block text-xs text-ink/72">
                  {t.sliceLine(t.results(row.results), share(row.winRate))}
                </span>
              </span>
              <span className={`num shrink-0 text-base font-bold ${amountTone(row.netMinor)}`}>
                {signed(row.netMinor)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </TileFrame>
  );
}
