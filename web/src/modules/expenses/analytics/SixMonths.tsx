import { formatMoney, type AnalyticsView } from '@magnetary/shared';
import { ChartTable } from '../../../components/ChartTable';
import { TileFrame } from '../../../components/Tile';
import { formatMonthYear, formatShortMonth } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { NEW_TAB, spendingHref } from '../spendingLinks';
import { barHeights, compactAmount } from './geometry';
import { messages } from './messages';
import { mostExpensiveSentence } from './text';

/** The height, in px, of the tallest bar. */
const BAR_MAX = 104;
/** The room, in px, a figure needs between the top of what has been spent and the dashed top edge: 16 of text and 4 of space. */
const FIGURE_ROOM = 20;

/** What was spent in each of the last six months. The current month is filled to what it has so far, and outlined to where it is heading. */
export function SixMonths({ data }: { data: AnalyticsView }) {
  const t = useT(messages);
  const { currency, state, months, pace } = data;
  const projected = state === 'current' && pace.projectedMinor ? pace.projectedMinor : null;
  // The projection is scaled with the rest, so it shows how far the month may climb.
  const heights = barHeights(
    [...months.map((month) => month.spentMinor), ...(projected === null ? [] : [projected])],
    BAR_MAX,
  );
  const sentence = mostExpensiveSentence(months);

  return (
    <TileFrame title={t.lastSixMonths} titleStyle="heading" tone="mint">
      {sentence === null ? (
        <p className="mt-2 text-sm">{t.noSpendingSix}</p>
      ) : (
        <>
          <p className="mt-1 text-sm">{sentence}</p>
          <div data-chart="months" className="mt-4 grid grid-cols-6 gap-2">
            {months.map((month, index) => {
              const current = index === months.length - 1;
              const outline = current && projected !== null ? heights[months.length]! : null;
              // Too little left to climb for the figure to fit under the dashed top edge: it goes above it, as the others do.
              const inside = outline !== null && outline - heights[index]! >= FIGURE_ROOM;
              const column = 'flex min-w-0 flex-col items-center justify-end gap-1 rounded-lg';
              // A month with spending opens its expenses in a new tab.
              const link =
                month.spentMinor > 0
                  ? {
                      href: spendingHref({ month: month.month }),
                      ...NEW_TAB,
                      'aria-label': t.openSpendingIn(formatMonthYear(month.month)),
                      className: `${column} outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal`,
                    }
                  : null;
              const Column = link === null ? 'div' : 'a';
              return (
                <Column key={month.month} {...(link ?? { className: column, 'aria-hidden': true })}>
                  {!inside && (
                    <span className="num text-xs font-semibold whitespace-nowrap">
                      {compactAmount(month.spentMinor)}
                    </span>
                  )}
                  <div className="relative w-8" style={{ height: Math.max(heights[index]!, outline ?? 0) }}>
                    {outline !== null && (
                      <div
                        data-bar="projection"
                        className="absolute inset-0 rounded-t-lg border-2 border-b-0 border-dashed border-teal"
                      >
                        {inside && (
                          // Just above what has been spent, inside the outline of where the month is heading.
                          <span
                            className="num absolute left-1/2 -translate-x-1/2 text-xs font-semibold whitespace-nowrap"
                            style={{ bottom: heights[index]! + 4 }}
                          >
                            {compactAmount(month.spentMinor)}
                          </span>
                        )}
                      </div>
                    )}
                    <div
                      data-bar="spent"
                      className="absolute inset-x-0 bottom-0 rounded-t-lg bg-teal"
                      style={{ height: heights[index] }}
                    />
                  </div>
                  <span className="text-xs">{formatShortMonth(month.month)}</span>
                </Column>
              );
            })}
          </div>
          <ChartTable
            caption={t.monthsCaption}
            head={[t.month, t.spent]}
            rows={months.map((month) => [formatMonthYear(month.month), formatMoney(month.spentMinor, currency)])}
          />
        </>
      )}
    </TileFrame>
  );
}
