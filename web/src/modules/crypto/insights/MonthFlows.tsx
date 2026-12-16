import { formatMoney, type DisplayCurrency, type MonthFlowView } from '@magnetary/shared';
import { useState } from 'react';
import { ChartTable } from '../../../components/ChartTable';
import { formatMonthYear, formatShortMonth } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { messages } from './messages';
import { InsightCard, Key } from './parts';

/** The height, in px, of the tallest bar. */
const BAR_MAX = 132;

/** Money in and out of the wallet in each of the last twelve months, side by side; pointing at a month shows its figures. */
export function MonthFlows({ months, currency }: { months: MonthFlowView[]; currency: DisplayCurrency }) {
  const t = useT(messages);
  const [active, setActive] = useState<number | null>(null);
  const high = Math.max(0, ...months.flatMap((month) => [month.inMinor, month.outMinor]));
  const height = (minor: number) => (high === 0 || minor === 0 ? 0 : Math.max(2, (minor / high) * BAR_MAX));
  const picked = active === null ? null : months[active]!;
  const label = picked ? formatMonthYear(picked.month) : t.last12;
  const inMinor = picked ? picked.inMinor : months.reduce((sum, month) => sum + month.inMinor, 0);
  const outMinor = picked ? picked.outMinor : months.reduce((sum, month) => sum + month.outMinor, 0);

  return (
    <InsightCard id="wallet-months" title={t.monthsTitle}>
      {high === 0 ? (
        <p className="mt-2 text-sm">{t.noFlows}</p>
      ) : (
        <>
          <div role="status" className="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-1">
            <span className="text-xs font-semibold text-ink/72">{label}</span>
            <Key swatch="bg-teal" label={t.in} value={formatMoney(inMinor, currency)} />
            <Key swatch="bg-blush-deep" label={t.out} value={formatMoney(outMinor, currency)} />
          </div>
          <div
            data-chart="month-flows"
            aria-hidden="true"
            className="mt-3 grid grid-cols-12 gap-0.5"
            onMouseLeave={() => setActive(null)}
          >
            {months.map((month, index) => (
              <div
                key={month.month}
                onMouseEnter={() => setActive(index)}
                className={`flex min-w-0 flex-col items-center gap-1 rounded-lg pt-1 ${active === index ? 'bg-track/70' : ''}`}
              >
                <div className="flex items-end gap-0.5" style={{ height: BAR_MAX }}>
                  <div
                    data-bar="in"
                    className="w-2.5 rounded-t-[4px] bg-teal"
                    style={{ height: height(month.inMinor) }}
                  />
                  <div
                    data-bar="out"
                    className="w-2.5 rounded-t-[4px] bg-blush-deep"
                    style={{ height: height(month.outMinor) }}
                  />
                </div>
                <span className="pb-1 text-[11px] text-ink/72">{formatShortMonth(month.month)}</span>
              </div>
            ))}
          </div>
          <ChartTable
            caption={t.monthsCaption}
            head={t.monthsHead}
            rows={months.map((month) => [
              formatMonthYear(month.month),
              formatMoney(month.inMinor, currency),
              formatMoney(month.outMinor, currency),
            ])}
          />
        </>
      )}
    </InsightCard>
  );
}
