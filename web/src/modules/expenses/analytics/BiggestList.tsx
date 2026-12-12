import { formatMoney, type AnalyticsExpense, type AnalyticsView } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { formatDay, formatMonthName } from '../../../lib/format';
import { nothingSpent } from './text';

/** The month's largest expenses, each with its category, date and account, and the account's own amount if it differs. */
export function BiggestList({ data }: { data: AnalyticsView }) {
  const { month, currency, state, biggest } = data;
  return (
    <TileFrame
      title={state === 'current' ? 'Biggest this month' : `Biggest in ${formatMonthName(month)}`}
      titleStyle="heading"
      tone="white"
    >
      {biggest.length === 0 ? (
        <p className="mt-2 text-sm">{nothingSpent(month, state)}</p>
      ) : (
        <ul className="mt-1">
          {biggest.map((expense) => (
            <li
              key={expense.transactionId}
              className="flex items-baseline justify-between gap-3 border-b border-ink/8 py-2 last:border-b-0"
            >
              <div className="min-w-0">
                <p className="truncate text-sm">{expense.title}</p>
                <p className="flex text-xs text-ink/72">{detail(expense, currency)}</p>
              </div>
              <span className="num shrink-0 text-sm font-semibold">{formatMoney(expense.amountMinor, currency)}</span>
            </li>
          ))}
        </ul>
      )}
    </TileFrame>
  );
}

/**
 * 'Shopping, Dec 4, Kapital Bank', and the account's own amount after it when it is not in the display currency. A line
 * too long for the row is cut short in its words, never in that amount.
 */
function detail(expense: AnalyticsExpense, currency: AnalyticsView['currency']) {
  const parts = [expense.categoryName, formatDay(expense.date), expense.accountName].filter(Boolean);
  return (
    <>
      <span className="truncate">{parts.join(', ')}</span>
      {expense.nativeCurrency !== currency && (
        <span className="shrink-0 whitespace-pre">
          , <span className="num">{formatMoney(expense.nativeMinor, expense.nativeCurrency)}</span>
        </span>
      )}
    </>
  );
}
