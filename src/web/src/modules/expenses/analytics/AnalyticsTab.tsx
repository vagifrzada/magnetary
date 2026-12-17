import type { PeriodState } from '@magnetary/shared';
import { LoadError } from '../../../components/parts';
import { TileFrame, type TileTone } from '../../../components/Tile';
import { ApiError } from '../../../lib/api';
import { useCurrency } from '../../../lib/currency';
import { formatMonthName, formatMonthYear } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { ratesMissingError } from '../../../lib/sheetErrors';
import { useAnalytics } from '../hooks';
import { BiggestList } from './BiggestList';
import { BillsSplit } from './BillsSplit';
import { CategoryDonut } from './CategoryDonut';
import { DayByDay } from './DayByDay';
import { IncomeChart } from './IncomeChart';
import { messages } from './messages';
import { PaceChart } from './PaceChart';
import { SixMonths } from './SixMonths';

type AnalyticsTabProps = {
  month: string;
  state: PeriodState;
};

/** Where the month went: its pace, categories, six months, each day, bills, income and the biggest expenses. */
export function AnalyticsTab({ month, state }: AnalyticsTabProps) {
  const t = useT(messages);
  const { currency } = useCurrency();
  const analytics = useAnalytics(month, currency, state !== 'future');

  if (state === 'future') {
    return (
      <TileFrame title={t.analytics} hideTitle>
        <p className="text-base">{t.notStarted(formatMonthYear(month))}</p>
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
      <TileFrame title={t.analytics} hideTitle>
        <LoadError
          message={ratesMissing ? ratesMissingError() : t.loadFailed}
          onRetry={() => void analytics.refetch()}
          retrying={analytics.isFetching}
        />
      </TileFrame>
    );
  }

  // Plain tiles at the charts' heights, so the page doesn't jump when they arrive.
  const paceTitle = state === 'current' ? t.spentSoFar : t.spentIn(formatMonthName(month));
  return (
    <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4">
      <LoadingTile title={paceTitle} tone="teal" height="h-72" />
      <LoadingTile title={t.whereItWent} tone="white" height="h-44" heading />
      <LoadingTile title={t.lastSixMonths} tone="mint" height="h-48" heading />
      <LoadingTile title={t.dayByDay} tone="butter" height="h-72" heading />
      <LoadingTile title={t.billsAgainstEveryday} tone="blush" height="h-14" heading />
      <LoadingTile title={t.incomeAgainstSpending} tone="lilac" height="h-36" heading />
      <LoadingTile
        title={state === 'current' ? t.biggestThisMonth : t.biggestIn(formatMonthName(month))}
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
