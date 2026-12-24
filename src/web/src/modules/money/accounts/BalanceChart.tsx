import type { Currency } from '@magnetary/shared';
import { DayLineChart } from '../../../components/DayLineChart';
import { useT } from '../../../lib/i18n';
import type { DayBalance } from './activity';
import { messages } from './messages';

/** The balance at the end of each day of the month. */
export function BalanceChart({ days, currency }: { days: DayBalance[]; currency: Currency }) {
  const t = useT(messages);
  return (
    <DayLineChart
      days={days.map(({ day, balanceMinor }) => ({ day, minor: balanceMinor }))}
      currency={currency}
      title={t.balanceByDay}
      valueLabel={t.balance}
      chartLabel={t.balanceChartLabel}
      tooFewDays={t.chartNeedsDays}
      caption={t.balanceCaption}
      tableHead={t.tableHead}
    />
  );
}
