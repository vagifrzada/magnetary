import { EXPENSES_TILES, formatMoney, type BillsTile } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { formatDay, formatMonthName, formatWeekday } from '../../../lib/format';
import { defineTile, type TileProps } from '../../types';

/** A bill this many days ahead or fewer is named by its weekday; a later one by its date. */
const WEEKDAY_DAYS = 6;
const DAY_MS = 24 * 60 * 60 * 1000;

/** What follows the bill's name: when it falls due, relative to today. */
function dueWording(next: NonNullable<BillsTile['next']>, today: string): string {
  if (next.overdue) return `overdue since ${formatDay(next.dueDate)}`;
  const days = Math.round((Date.parse(next.dueDate) - Date.parse(today)) / DAY_MS);
  if (days === 0) return 'due today';
  return `next, ${days <= WEEKDAY_DAYS ? formatWeekday(next.dueDate) : formatDay(next.dueDate)}`;
}

function BillsTileView({ data, currency, today }: TileProps<BillsTile>) {
  const { next } = data;
  const title = `Monthly bills (${formatMonthName(data.month)})`;

  if (!data.hasBills) {
    return (
      <TileFrame title={title} to="/expenses/monthly-bills" tone="blush">
        <p className="mt-2 text-sm">No bills yet. Add the ones you pay every month.</p>
      </TileFrame>
    );
  }

  return (
    <TileFrame title={title} to="/expenses/monthly-bills" tone="blush">
      {data.total > 0 && (
        <p className="num mt-1 text-[26px] leading-none font-extrabold tracking-[-0.02em]">
          {`${data.paid} of ${data.total}`}
          <span className="sr-only"> paid</span>
        </p>
      )}
      <p className="mt-2 text-sm">
        {data.total === 0 ? (
          `Nothing due in ${formatMonthName(data.month)}.`
        ) : data.paid < data.total ? (
          <>
            <span className="num">{formatMoney(data.dueMinor, currency)}</span> still due.
          </>
        ) : (
          'All paid.'
        )}
        {next !== null && (
          <>
            {' '}
            {/* On its own line when it is long; the wording flows after it and wraps. */}
            <span className="inline-block max-w-full truncate align-bottom">{next.name}</span> {dueWording(next, today)}
          </>
        )}
      </p>
    </TileFrame>
  );
}

export const billsTile = defineTile<BillsTile>({
  id: EXPENSES_TILES.bills,
  title: 'Monthly bills',
  order: 40,
  size: 'half',
  Component: BillsTileView,
});
