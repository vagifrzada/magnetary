import {
  formatMoney,
  inYears,
  isPeriodKey,
  monthOf,
  nextPeriod,
  previousPeriod,
  type TradeView,
  type TradingMonthView,
} from '@magnetary/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { PAGE_ACTION_CLASS } from '../../components/formControls';
import { LoadError, SkeletonRows } from '../../components/parts';
import { PeriodSwitcher } from '../../components/PeriodSwitcher';
import { TileFrame } from '../../components/Tile';
import { useCurrency } from '../../lib/currency';
import { formatDay, formatMonthName, formatMonthYear, formatSignedMoney, formatSignedPercent } from '../../lib/format';
import { useT } from '../../lib/i18n';
import { relativePeriod } from '../../lib/periodLabel';
import { useToday } from '../../lib/useToday';
import { BalanceCard } from './BalanceCard';
import { DayInfo, DayPanel } from './DayPanel';
import { amountTone, share } from './format';
import { useTradingMonth } from './hooks';
import { messages } from './messages';
import { MonthGrid } from './MonthGrid';
import { PlanSheet } from './PlanSheet';
import { TradeSheet } from './TradeSheet';
import { TradingHeader } from './TradingHeader';

/** The day the sheet is open for, with the result its form edits or null for a new one; `switched` inside the sheet. */
type Editing = { date: string; trade: TradeView | null; switched?: boolean };

/**
 * The month's trading as a calendar, with the chosen day beside it. The address is `?month=<key>&day=<date>`: no month
 * is the current one, and no day is today, or in another month its last trading day (else the 1st).
 */
export function CalendarPage() {
  const t = useT(messages);
  const [params, setParams] = useSearchParams();
  const { currency } = useCurrency();
  const today = useToday().date;
  const current = monthOf(today);
  const asked = params.get('month');
  const month = asked !== null && isPeriodKey('month', asked) && asked <= current ? asked : current;
  const view = useTradingMonth(month, currency);
  const [editing, setEditing] = useState<Editing | null>(null);
  // The sheet keeps what it was open for while it slides away.
  const [sheetOpen, setSheetOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);

  const askedDay = params.get('day');
  const day =
    askedDay !== null && isPeriodKey('day', askedDay) && monthOf(askedDay) === month && askedDay <= today
      ? askedDay
      : month === current
        ? today
        : (view.data?.days.at(-1)?.date ?? `${month}-01`);

  function goMonth(next: string) {
    if (!inYears(next)) return;
    setParams(next === current ? {} : { month: next });
  }

  // Days are looked through quickly, so they don't fill the history.
  function pickDay(next: string) {
    setParams({ ...(month !== current && { month }), day: next }, { replace: true });
  }

  /** A tap on any day opens it: on its first result, or on a new one when it has none. */
  function openDay(next: string) {
    if (next <= today) pickDay(next);
    openSheet({ date: next, trade: view.data?.trades.find((trade) => trade.date === next) ?? null });
  }

  function openSheet(next: Editing) {
    setEditing(next);
    setSheetOpen(true);
  }

  const relative = relativePeriod('month', month, today);

  return (
    <div className="flex flex-col gap-5">
      <TradingHeader>
        {view.data && (
          <button type="button" onClick={() => setPlanOpen(true)} className={PAGE_ACTION_CLASS}>
            {t.plan}
          </button>
        )}
        <PeriodSwitcher
          previousLabel={t.previous.month}
          nextLabel={t.next.month}
          onPrevious={() => goMonth(previousPeriod('month', month))}
          onNext={() => goMonth(nextPeriod('month', month))}
          nextDisabled={month === current}
          label={
            <h2>
              {formatMonthYear(month)}
              {relative && <span className="block text-xs font-normal text-ink/72">{relative}</span>}
            </h2>
          }
        />
      </TradingHeader>
      <BalanceCard />
      {view.data ? (
        <>
          <MonthFigures data={view.data} />
          <div className="grid items-start gap-2.5 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <MonthGrid data={view.data} today={today} selected={day} onSelect={openDay} />
            <DayPanel
              data={view.data}
              date={day}
              today={today}
              onAdd={() => openSheet({ date: day, trade: null })}
              onEdit={(trade) => openSheet({ date: trade.date, trade })}
            />
          </div>
          {editing && (
            <TradeSheet
              open={sheetOpen}
              date={editing.date}
              trade={editing.trade}
              switched={editing.switched}
              coins={view.data.coins}
              today={today}
              onClose={() => setSheetOpen(false)}
            >
              <DayInfo
                data={view.data}
                date={editing.date}
                today={today}
                editing={editing.trade}
                onAdd={() => openSheet({ date: editing.date, trade: null, switched: true })}
                onEdit={(trade) => openSheet({ date: trade.date, trade, switched: true })}
              />
            </TradeSheet>
          )}
          <PlanSheet open={planOpen} plan={view.data.plan} onClose={() => setPlanOpen(false)} />
        </>
      ) : (
        <TileFrame title={t.calendar} titleStyle="heading" busy={view.isPending}>
          {view.isError ? (
            <LoadError message={t.loadError} onRetry={() => void view.refetch()} retrying={view.isFetching} />
          ) : (
            <SkeletonRows count={4} />
          )}
        </TileFrame>
      )}
    </div>
  );
}

const FIGURE = 'num num-public mt-1 text-[26px] leading-tight font-extrabold';

/** The month's profit with its target, how often a result wins, and the green days. */
function MonthFigures({ data }: { data: TradingMonthView }) {
  const t = useT(messages);
  const { summary, target, returnRate, currency } = data;
  const net = formatSignedMoney(summary.netMinor, currency);
  const filled = target === null ? 0 : Math.min(100, Math.max(0, target.reached * 100));

  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      <div className="col-span-2">
        <TileFrame title={t.profitIn(formatMonthName(data.month))}>
          <p
            className={`num mt-1 leading-tight font-extrabold tracking-[-0.02em] ${amountTone(summary.netMinor)} ${net.length > 12 ? 'text-[26px]' : 'text-[30px]'}`}
          >
            {net}
          </p>
          {returnRate !== null && (
            <p className="num text-sm text-ink/72">{t.ofCapital(formatSignedPercent(returnRate))}</p>
          )}
          {target !== null && (
            <div className="mt-2.5">
              <div
                role="progressbar"
                aria-label={t.targetLabel}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(filled)}
                className="h-2 overflow-hidden rounded-full bg-track"
              >
                <div className="h-full rounded-full bg-teal" style={{ width: `${filled}%` }} />
              </div>
              <p className="num mt-1.5 text-xs text-ink/72">
                {t.targetLine(share(Math.max(0, target.reached)), formatMoney(target.minor, currency))}
              </p>
            </div>
          )}
        </TileFrame>
      </div>
      <TileFrame title={t.winRate}>
        <p className={FIGURE}>{share(summary.winRate)}</p>
        <p className="num num-public text-sm text-ink/72">
          {summary.results === 0 ? t.noResults : t.wonLost(summary.wins, summary.losses)}
        </p>
      </TileFrame>
      <TileFrame title={t.greenDays}>
        <p className={FIGURE}>{summary.days === 0 ? '–' : t.outOf(summary.greenDays, summary.days)}</p>
        <p className="num text-sm text-ink/72">
          {summary.bestDay === null
            ? t.noGreenDay
            : t.bestOn(formatSignedMoney(summary.bestDay.netMinor, currency), formatDay(summary.bestDay.date))}
        </p>
      </TileFrame>
    </div>
  );
}
