import type { PeriodState } from '@magnetary/shared';
import { LoadError } from '../../../components/parts';
import { TileFrame, type TileTone } from '../../../components/Tile';
import { ApiError } from '../../../lib/api';
import { useCurrency } from '../../../lib/currency';
import { formatMonthName, formatMonthYear } from '../../../lib/format';
import { RATES_MISSING_ERROR } from '../../../lib/sheetErrors';
import { useAnalytics } from '../hooks';
import { BiggestList } from './BiggestList';
import { BillsSplit } from './BillsSplit';
import { CategoryDonut } from './CategoryDonut';
import { DayByDay } from './DayByDay';
import { IncomeChart } from './IncomeChart';
import { PaceChart } from './PaceChart';
import { SixMonths } from './SixMonths';

type AnalyticsTabProps = {
  month: string;
  state: PeriodState;
};

/** Where the month went: its pace, categories, six months, each day, bills, income and the biggest expenses. */
export function AnalyticsTab({ month, state }: AnalyticsTabProps) {
  const { currency } = useCurrency();
  const analytics = useAnalytics(month, currency, state !== 'future');

  if (state === 'future') {
    return (
      <TileFrame title="Analytics" hideTitle>
        <p className="text-base">{formatMonthYear(month)} hasn’t started yet.</p>
      </TileFrame>
    );
  }

  if (analytics.data) {
    return (
      <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4">
        <PaceChart data={analytics.data} />
        <CategoryDonut data={analytics.data} />
        <SixMonths data={analytics.data} />
        <DayByDay data={analytics.data} />
        <BillsSplit data={analytics.data} />
        <IncomeChart data={analytics.data} />
        <BiggestList data={analytics.data} />
      </div>
    );
  }

  if (analytics.isError) {
    const ratesMissing = analytics.error instanceof ApiError && analytics.error.code === 'rates_missing';
    return (
      <TileFrame title="Analytics" hideTitle>
        <LoadError
          message={ratesMissing ? RATES_MISSING_ERROR : 'Couldn’t load analytics.'}
          onRetry={() => void analytics.refetch()}
          retrying={analytics.isFetching}
        />
      </TileFrame>
    );
  }

  // Plain tiles at the charts' heights, so the page doesn't jump when they arrive.
  const paceTitle = state === 'current' ? 'Spent so far' : `Spent in ${formatMonthName(month)}`;
  return (
    <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4">
      <LoadingTile title={paceTitle} tone="teal" height="h-72" />
      <LoadingTile title="Where it went" tone="white" height="h-44" heading />
      <LoadingTile title="Last six months" tone="mint" height="h-48" heading />
      <LoadingTile title="Day by day" tone="butter" height="h-72" heading />
      <LoadingTile title="Bills against everyday spending" tone="blush" height="h-14" heading />
      <LoadingTile title="Income against spending" tone="lilac" height="h-36" heading />
      <LoadingTile
        title={state === 'current' ? 'Biggest this month' : `Biggest in ${formatMonthName(month)}`}
        tone="white"
        height="h-48"
        heading
      />
    </div>
  );
}

function LoadingTile({
  title,
  tone,
  height,
  heading,
}: {
  title: string;
  tone: TileTone;
  height: string;
  heading?: boolean;
}) {
  return (
    <TileFrame title={title} tone={tone} titleStyle={heading ? 'heading' : 'label'} busy>
      <div
        aria-hidden="true"
        className={`mt-3 rounded-2xl ${height} ${tone === 'teal' ? 'bg-white/10' : 'bg-ink/8'}`}
      />
    </TileFrame>
  );
}
