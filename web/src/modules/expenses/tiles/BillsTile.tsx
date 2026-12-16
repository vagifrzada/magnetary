import { EXPENSES_TILES, formatMoney, type BillsTile } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { formatDay, formatMonthName } from '../../../lib/format';
import { appLocale, dateLocale, tr, useT } from '../../../lib/i18n';
import { defineTile, type TileProps } from '../../types';
import { messages } from './messages';

/** A bill this many days ahead or fewer is named by its weekday; a later one by its date. */
const WEEKDAY_DAYS = 6;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The weekday: short in English ('Fri'), in full in Azerbaijani ('cümə'), which reads it inside a sentence. */
function weekdayName(date: string): string {
  const style = appLocale() === 'az' ? 'long' : 'short';
  return new Intl.DateTimeFormat(dateLocale(), { weekday: style, timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

/** What follows the bill's name: when it falls due, relative to today. */
function dueWording(next: NonNullable<BillsTile['next']>, today: string): string {
  const t = tr(messages);
  if (next.overdue) return t.overdueSince(formatDay(next.dueDate));
  const days = Math.round((Date.parse(next.dueDate) - Date.parse(today)) / DAY_MS);
  if (days === 0) return t.dueToday;
  return days <= WEEKDAY_DAYS ? t.nextWeekday(weekdayName(next.dueDate)) : t.nextDate(formatDay(next.dueDate));
}

function BillsTileView({ data, currency, today }: TileProps<BillsTile>) {
  const t = useT(messages);
  const { next } = data;
  const title = t.billsTitle(formatMonthName(data.month));

  if (!data.hasBills) {
    return (
      <TileFrame title={title} to="/expenses/monthly-bills" tone="blush">
        <p className="mt-2 text-sm">{t.noBills}</p>
      </TileFrame>
    );
  }

  return (
    <TileFrame title={title} to="/expenses/monthly-bills" tone="blush">
      {data.total > 0 && (
        <p className="num mt-1 text-[26px] leading-none font-extrabold tracking-[-0.02em]">
          {t.ofTotal(data.paid, data.total)}
          <span className="sr-only">{t.paidSuffix}</span>
        </p>
      )}
      <p className="mt-2 text-sm">
        {data.total === 0
          ? t.nothingDue(formatMonthName(data.month))
          : data.paid < data.total
            ? t.stillDue(<span className="num">{formatMoney(data.dueMinor, currency)}</span>)
            : t.allPaid}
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
  get title() {
    return tr(messages).monthlyBills;
  },
  order: 40,
  size: 'half',
  Component: BillsTileView,
});
