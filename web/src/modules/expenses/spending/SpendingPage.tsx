import { formatMoney } from '@board/shared';
import { useId, useState } from 'react';
import { Select } from '../../../components/formControls';
import { ApiError } from '../../../lib/api';
import { useCurrency } from '../../../lib/currency';
import { formatMonthYear } from '../../../lib/format';
import { RATES_MISSING_ERROR } from '../../../lib/sheetErrors';
import { LoadError, SkeletonRows } from '../../../components/parts';
import { TileFrame } from '../../../components/Tile';
import { useNetworth } from '../../money/public';
import { useSpending, type SpendingData } from './hooks';
import { NetWorthLine, StackedColumns } from './SpendingCharts';

/** The load failure copy: a missing rate book has its own message. */
function loadErrorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError && error.status === 503 && error.code === 'rates_missing'
    ? RATES_MISSING_ERROR
    : fallback;
}

/** Where the month went, month by month, and how net worth has moved: the Analytics tab of Expenses. */
export function SpendingPage() {
  const { currency } = useCurrency();
  const spending = useSpending(currency);
  const networth = useNetworth(currency);
  const [month, setMonth] = useState<string | null>(null);
  const [shown, setShown] = useState<6 | 12>(6);

  return (
    <div className="flex flex-col gap-2.5">
      {spending.data ? (
        <>
          <ByCategory data={spending.data} month={month} onMonth={setMonth} />
          <TileFrame title="Month by month" tone="mint">
            <div className="mt-2">
              <MonthsToggle shown={shown} onChange={setShown} />
            </div>
            <div className="mt-3">
              <StackedColumns data={spending.data} shown={shown} />
            </div>
          </TileFrame>
        </>
      ) : spending.isError ? (
        <TileFrame title="By category">
          <LoadError
            message={loadErrorMessage(spending.error, 'Couldn’t load spending.')}
            onRetry={() => void spending.refetch()}
            retrying={spending.isFetching}
          />
        </TileFrame>
      ) : (
        <>
          <TileFrame title="By category" busy>
            <SkeletonRows count={4} />
          </TileFrame>
          <TileFrame title="Month by month" tone="mint" busy>
            <SkeletonRows count={2} />
          </TileFrame>
        </>
      )}
      {/* Teal for the chart; the loading and error states are drawn for a light tile. */}
      <TileFrame title="Net worth" tone={networth.data ? 'teal' : 'white'} busy={networth.isPending}>
        <div className="mt-2">
          {networth.data ? (
            <NetWorthLine data={networth.data} />
          ) : networth.isError ? (
            <LoadError
              message={loadErrorMessage(networth.error, 'Couldn’t load net worth history.')}
              onRetry={() => void networth.refetch()}
              retrying={networth.isFetching}
            />
          ) : (
            <SkeletonRows count={2} />
          )}
        </div>
      </TileFrame>
    </div>
  );
}

type ByCategoryProps = {
  data: SpendingData;
  month: string | null;
  onMonth: (month: string) => void;
};

/** One month split by category: thin plain bars, largest first, each with its amount and share. */
function ByCategory({ data, month, onMonth }: ByCategoryProps) {
  const pickerId = useId();
  const chosen = month !== null && data.months.includes(month) ? month : data.months.at(-1);
  const index = chosen === undefined ? -1 : data.months.indexOf(chosen);
  const total = index >= 0 ? data.totals[index] : 0;
  const rows = data.categories
    .map(({ categoryId, name, totals }) => ({ categoryId, name, amount: totals[index] ?? 0 }))
    .filter((row) => row.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  const largest = rows[0]?.amount ?? 0;

  return (
    <TileFrame title="By category">
      <div className="-mx-2 mt-1">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-2 pb-2">
          <div className="flex items-center gap-2">
            <label htmlFor={pickerId} className="text-sm font-medium text-ink/72">
              Month
            </label>
            {/* The shared select: Safari ignores the height of a select drawn natively. */}
            <Select
              compact
              id={pickerId}
              value={chosen}
              onChange={(event) => onMonth(event.target.value)}
            >
              {[...data.months].reverse().map((value) => (
                <option key={value} value={value}>
                  {formatMonthYear(value)}
                </option>
              ))}
            </Select>
          </div>
          {rows.length > 0 && (
            <span className="num text-[26px] leading-none font-extrabold text-ink">
              {formatMoney(total, data.currency)}
            </span>
          )}
        </div>
        {rows.length === 0 ? (
          <p className="px-2 py-3 text-base text-ink/72">No spending this month yet.</p>
        ) : (
          <ul aria-label="Spending by category">
            {rows.map((row) => (
              <li key={row.categoryId} className="px-2 py-2">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="min-w-0 text-base text-ink">{row.name}</span>
                  <span className="num flex shrink-0 items-baseline gap-3 text-sm text-ink">
                    <span>{formatMoney(row.amount, data.currency)}</span>
                    <span className="w-10 text-right text-ink/72">{share(row.amount, total)}</span>
                  </span>
                </div>
                <div aria-hidden="true" className="mt-1.5 h-2 rounded-full bg-track">
                  <div
                    className="h-full rounded-full bg-teal"
                    style={{ width: `${(row.amount / largest) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </TileFrame>
  );
}

function share(amount: number, total: number): string {
  const percent = Math.round((amount / total) * 100);
  return percent < 1 ? '<1%' : `${percent}%`;
}

/** The 6 or 12 months choice, as native radios so the arrow keys work. */
function MonthsToggle({ shown, onChange }: { shown: 6 | 12; onChange: (shown: 6 | 12) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="Months shown"
      className="inline-flex rounded-full bg-white p-1"
    >
      {([6, 12] as const).map((count) => (
        <label key={count} className="relative">
          <input
            type="radio"
            name="months-shown"
            checked={shown === count}
            onChange={() => onChange(count)}
            className="peer sr-only"
          />
          <span className="flex min-h-11 min-w-24 items-center justify-center rounded-full px-4 text-sm font-medium text-ink transition-colors peer-checked:bg-ink peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal">
            {count} months
          </span>
        </label>
      ))}
    </div>
  );
}
