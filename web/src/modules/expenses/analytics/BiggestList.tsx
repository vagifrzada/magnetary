import { formatMoney, type AnalyticsExpense, type AnalyticsView } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { formatDay, formatMonthName } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { NEW_TAB, spendingHref } from '../spendingLinks';
import { messages } from './messages';
import { nothingSpent } from './text';

/** The month's largest expenses, each with its category, date and account, and the account's own amount if it differs. */
export function BiggestList({ data }: { data: AnalyticsView }) {
  const t = useT(messages);
  const { month, currency, state, biggest } = data;
  return (
    <TileFrame
      title={state === 'current' ? t.biggestThisMonth : t.biggestIn(formatMonthName(month))}
      titleStyle="heading"
      tone="white"
    >
      {biggest.length === 0 ? (
        <p className="mt-2 text-sm">{nothingSpent(month, state)}</p>
      ) : (
        <ul className="mt-1">
          {biggest.map((expense) => (
            <li key={expense.transactionId} className="border-b border-ink/8 last:border-b-0">
              {/* The expense opens on the Spending page in a new tab, over its day. */}
              <a
                href={spendingHref({ month, day: expense.date, tx: expense.transactionId })}
                {...NEW_TAB}
                aria-label={t.openExpense(expense.title, formatDay(expense.date))}
                className="-mx-2 flex min-h-11 items-baseline justify-between gap-3 rounded-lg px-2 py-2 outline-offset-0 focus-visible:outline-2 focus-visible:outline-teal"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm">{expense.title}</p>
                  <p className="flex text-xs text-ink/72">{detail(expense, currency)}</p>
                </div>
                <span className="num shrink-0 text-sm font-semibold">{formatMoney(expense.amountMinor, currency)}</span>
              </a>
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
