import {
  inYears,
  isPeriodKey,
  monthOf,
  nextPeriod,
  PERIOD_KINDS,
  periodKey,
  previousPeriod,
  type DisplayCurrency,
  type PeriodKind,
  type TradingReviewPoint,
  type TradingReviewView,
} from '@magnetary/shared';
import { useId } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PAGE_ACTION_CLASS, PRIMARY_BUTTON_CLASS } from '../../components/formControls';
import { LoadError, SkeletonRows } from '../../components/parts';
import { PeriodSwitcher } from '../../components/PeriodSwitcher';
import { PeriodTabs } from '../../components/PeriodTabs';
import { TileFrame } from '../../components/Tile';
import { useCurrency } from '../../lib/currency';
import { formatDay, formatDayHeading, formatSignedMoney } from '../../lib/format';
import { useT } from '../../lib/i18n';
import { useMeLlm, useSettings } from '../../lib/me';
import { formatPeriod, relativePeriod } from '../../lib/periodLabel';
import { zoneDate } from '../../lib/today';
import { useToday } from '../../lib/useToday';
import { Figures } from './Figures';
import { amountTone } from './format';
import { useMakeReview, useTradingReview } from './hooks';
import { messages } from './messages';
import { TradingHeader } from './TradingHeader';

/** Fewer results than this are too few to prove anything; the server tells the assistant the same. */
const FEW_RESULTS = 20;

/**
 * What the assistant makes of a day, a week, a month or a year of trading. The address is
 * `?tab=day|week|year&period=<key>`; no tab means the month.
 */
export function ReviewPage() {
  const t = useT(messages);
  const [params, setParams] = useSearchParams();
  const { currency } = useCurrency();
  const today = useToday().date;
  const baseId = useId();
  const kind = PERIOD_KINDS.find((one) => one === params.get('tab')) ?? 'month';
  const current = periodKey(kind, today);
  const asked = params.get('period');
  const period = asked !== null && isPeriodKey(kind, asked) && asked <= current ? asked : current;
  const view = useTradingReview(kind, period, currency);

  function go(nextKind: PeriodKind, key: string | null) {
    const next = new URLSearchParams();
    if (nextKind !== 'month') next.set('tab', nextKind);
    if (key !== null) {
      if (!inYears(key)) return;
      if (key !== periodKey(nextKind, today)) next.set('period', key);
    }
    setParams(next);
  }

  let relative: string | null;
  if (kind !== 'day') relative = relativePeriod(kind, period, today);
  else relative = period === today ? t.today : period === previousPeriod('day', today) ? t.yesterday : null;

  return (
    <div className="flex flex-col gap-5">
      <TradingHeader title={t.reviewTitle} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodTabs
          value={kind}
          kinds={PERIOD_KINDS}
          labels={t.reviewTabs}
          label={t.reviewPeriod}
          idBase={baseId}
          onSelect={(next) => go(next, null)}
        />
        <PeriodSwitcher
          previousLabel={t.previous[kind]}
          nextLabel={t.next[kind]}
          onPrevious={() => go(kind, previousPeriod(kind, period))}
          onNext={() => go(kind, nextPeriod(kind, period))}
          nextDisabled={period === current}
          label={
            <h2>
              {kind === 'day' ? formatDayHeading(period) : formatPeriod(kind, period)}
              {relative !== null && <span className="block text-sm font-medium text-ink/72">{relative}</span>}
            </h2>
          }
        />
      </div>
      <div
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-${kind}`}
        className="flex flex-col gap-2.5"
      >
        {view.data === undefined ? (
          <TileFrame title={t.review} titleStyle="heading" busy={view.isPending}>
            {view.isError ? (
              <LoadError message={t.loadError} onRetry={() => void view.refetch()} retrying={view.isFetching} />
            ) : (
              <SkeletonRows count={4} />
            )}
          </TileFrame>
        ) : view.data.summary.results === 0 ? (
          <TileFrame title={t.review} titleStyle="heading">
            <p className="mt-2 text-base">{t.noReviewResults}</p>
          </TileFrame>
        ) : (
          <>
            <Figures summary={view.data.summary} currency={view.data.currency} />
            <Review view={view.data} />
          </>
        )}
      </div>
    </div>
  );
}

function Review({ view }: { view: TradingReviewView }) {
  const t = useT(messages);
  const { available } = useMeLlm();
  const { llm } = useSettings().settings;
  const on = llm.enabled && llm.reviews;
  const { make, making } = useMakeReview(view.kind, view.period, view.currency);
  const { review, currency } = view;

  if (review === null)
    return (
      <TileFrame title={t.review} titleStyle="heading" className="!p-5" busy={making}>
        <p className="mt-2 max-w-2xl text-base">{t.reviewLine}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {!available ? (
            <p className="text-sm text-ink/72">{t.assistantMissing}</p>
          ) : !on ? (
            <ReviewsOff />
          ) : (
            <>
              <button type="button" onClick={make} disabled={making} className={PRIMARY_BUTTON_CLASS}>
                {making ? t.reviewing : t.makeReview[view.kind]}
              </button>
              <p role="status" className="text-sm text-ink/72">
                {making && t.reviewingLine}
              </p>
            </>
          )}
        </div>
      </TileFrame>
    );

  return (
    <>
      <TileFrame title={t.inShort} tone="ink" className="!p-5" busy={making}>
        <p className="mt-1.5 max-w-3xl text-xl leading-snug font-bold">{review.headline}</p>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p role="status" className="num num-public min-w-0 text-sm text-white/75">
            {making
              ? t.reviewingLine
              : t.basedOn(t.results(review.results), formatDay(zoneDate(new Date(review.createdAt))))}
            {!making && review.results < FEW_RESULTS && <span className="block">{t.earlySigns}</span>}
            {!making && review.outdated && <span className="block font-semibold text-white">{t.outdated}</span>}
          </p>
          {available && on && (
            <button type="button" onClick={make} disabled={making} className={PAGE_ACTION_CLASS}>
              {making ? t.reviewing : t.reviewAgain}
            </button>
          )}
        </div>
      </TileFrame>
      <div className="grid gap-2.5 lg:grid-cols-2">
        <Points title={t.works} points={review.working} empty={t.nothingWorks} currency={currency} />
        <Points title={t.toFix} points={review.losing} empty={t.nothingToFix} currency={currency} />
      </div>
      {review.rules.length > 0 && (
        <TileFrame title={t.rules} titleStyle="heading" tone="butter" className="!p-5">
          <ol className="mt-3 flex flex-col gap-3">
            {review.rules.map((rule, index) => (
              <li key={rule} className="flex gap-3 text-base">
                <span
                  aria-hidden="true"
                  className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-xs font-bold text-white"
                >
                  {index + 1}
                </span>
                {rule}
              </li>
            ))}
          </ol>
        </TileFrame>
      )}
    </>
  );
}

function ReviewsOff() {
  const t = useT(messages);
  return (
    <>
      <p className="text-sm text-ink/72">{t.reviewsOff}</p>
      <Link to="/settings/assistant" className={`${PAGE_ACTION_CLASS} min-h-11`}>
        {t.enable}
      </Link>
    </>
  );
}

type PointsProps = { title: string; points: TradingReviewPoint[]; empty: string; currency: DisplayCurrency };

/** What works or costs money, each with what its trades came to; a trade opens its day on the calendar. */
function Points({ title, points, empty, currency }: PointsProps) {
  const t = useT(messages);
  return (
    <TileFrame title={title} titleStyle="heading" className="!p-5">
      {points.length === 0 ? (
        <p className="mt-2 text-base">{empty}</p>
      ) : (
        <ul className="mt-1 divide-y divide-ink/8">
          {points.map((point) => (
            <li key={point.title} className="flex flex-col gap-1.5 py-4 last:pb-0">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-base font-bold">{point.title}</h3>
                <p className={`num shrink-0 text-base font-bold ${amountTone(point.netMinor)}`}>
                  {formatSignedMoney(point.netMinor, currency)}
                </p>
              </div>
              <p className="text-base">{point.detail}</p>
              {point.reason !== '' && (
                <p className="text-sm text-ink/72">
                  <span className="font-semibold text-ink">{t.likelyWhy}</span> {point.reason}
                </p>
              )}
              <ul className="mt-1 flex flex-wrap gap-x-1.5 gap-y-3">
                {point.trades.map((trade) => (
                  <li key={trade.id}>
                    <Link
                      to={`/trading/calendar?month=${monthOf(trade.date)}&day=${trade.date}`}
                      className="num num-public relative inline-flex h-8 items-center rounded-full bg-mist px-2.5 text-xs font-semibold text-ink outline-offset-2 after:absolute after:inset-x-0 after:-inset-y-1.5 focus-visible:outline-2 focus-visible:outline-teal"
                    >
                      {[trade.symbol ?? t.wholeDay, trade.side && t.side[trade.side], formatDay(trade.date)]
                        .filter(Boolean)
                        .join(' · ')}
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </TileFrame>
  );
}
