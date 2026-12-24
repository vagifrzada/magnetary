import { formatMoney, type AnalyticsView } from '@magnetary/shared';
import type { ReactNode } from 'react';
import { ChartTable } from '../../../components/ChartTable';
import { TileFrame } from '../../../components/Tile';
import { formatMonthYear, formatShortMonth } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { incomeHref, NEW_TAB, spendingHref } from '../spendingLinks';
import { barHeights } from './geometry';
import { messages } from './messages';
import { keptSentence } from './text';

/** The height, in px, of the tallest bar. */
const BAR_MAX = 80;

/** The income of the month and the two before it beside what was spent, scaled together, and the share it kept. */
export function IncomeChart({ data }: { data: AnalyticsView }) {
  const t = useT(messages);
  const { currency, income, state } = data;
  const sentence = keptSentence(income, state);
  const heights = barHeights(
    [...income.map((month) => month.incomeMinor), ...income.map((month) => month.spentMinor)],
    BAR_MAX,
  );

  return (
    <TileFrame title={t.incomeAgainstSpending} titleStyle="heading" tone="lilac">
      {sentence === null ? (
        <p className="mt-2 text-sm">{t.noIncomeOrSpending}</p>
      ) : (
        <>
          <p className="mt-1 text-sm">{sentence}</p>
          <div data-chart="income" className="mt-4 grid grid-cols-3 gap-2">
            {income.map((month, index) => (
              <div key={month.month} className="flex min-w-0 flex-col items-center gap-1">
                <div className="flex items-end gap-1" style={{ height: BAR_MAX }}>
                  {/* Income opens the month's income on Transactions, spending the month's expenses, both in a new tab. */}
                  <Bar
                    href={incomeHref(month.month)}
                    label={t.openIncomeIn(formatMonthYear(month.month))}
                    shown={month.incomeMinor > 0}
                  >
                    <div data-bar="income" className="w-8 rounded-t-lg bg-ink/18" style={{ height: heights[index] }} />
                  </Bar>
                  <Bar
                    href={spendingHref({ month: month.month })}
                    label={t.openSpendingIn(formatMonthYear(month.month))}
                    shown={month.spentMinor > 0}
                  >
                    <div
                      data-bar="spent"
                      className="w-8 rounded-t-lg bg-ink"
                      style={{ height: heights[income.length + index] }}
                    />
                  </Bar>
                </div>
                <span className="text-xs">{formatShortMonth(month.month)}</span>
              </div>
            ))}
          </div>
          <ul aria-label={t.legend} className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-[3px] bg-ink/18" />
              {t.income}
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-[3px] bg-ink" />
              {t.spent}
            </li>
          </ul>
          <ChartTable
            caption={t.incomeCaption}
            head={[t.month, t.income, t.spent, t.kept]}
            rows={income.map((month) => [
              formatMonthYear(month.month),
              formatMoney(month.incomeMinor, currency),
              formatMoney(month.spentMinor, currency),
              formatMoney(month.incomeMinor - month.spentMinor, currency),
            ])}
          />
        </>
      )}
    </TileFrame>
  );
}

/** The full height of the chart is the link, so a short bar is still easy to hit; a bar of nothing is no link. */
function Bar({ href, label, shown, children }: { href: string; label: string; shown: boolean; children: ReactNode }) {
  if (!shown)
    return (
      <div aria-hidden="true" className="flex h-full items-end">
        {children}
      </div>
    );
  return (
    <a
      href={href}
      {...NEW_TAB}
      aria-label={label}
      className="flex h-full items-end rounded-t-lg outline-offset-2 focus-visible:outline-2 focus-visible:outline-ink"
    >
      {children}
    </a>
  );
}
