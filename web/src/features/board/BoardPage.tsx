import { monthOf } from '@board/shared';
import { ApiError } from '../../lib/api';
import { useCurrency } from '../../lib/currency';
import { useBoard } from '../../lib/queries';
import { useToday } from '../../lib/useToday';
import { BillsChecklist } from './BillsChecklist';
import { LimitsList, LimitsSkeleton } from './LimitsList';
import { NetWorthBand, NetWorthBandSkeleton } from './NetWorthBand';
import { LoadError } from './parts';
import { TodayList } from './TodayList';

/**
 * The home screen: net worth, today's to-dos and note, this month's bills and the category limits.
 * Today and the bills load on their own, so either can fail without taking the rest down. And when
 * the board itself fails, they stay usable: only the net worth band, limits and coming up need it.
 */
export function BoardPage() {
  const { currency } = useCurrency();
  const today = useToday().date;
  const board = useBoard(currency);
  const view = board.data;

  const failed = view === undefined && board.isError;
  const ratesMissing = board.error instanceof ApiError && board.error.code === 'rates_missing';

  return (
    <div aria-busy={(view === undefined && !failed) || undefined} className="flex flex-col gap-9">
      <h1 className="sr-only">Board</h1>
      {view ? (
        <NetWorthBand netWorth={view.netWorth} currency={view.currency} />
      ) : failed ? (
        <div className="pt-6">
          <LoadError
            message={
              ratesMissing
                ? 'Exchange rates aren’t loaded yet. Try again in a minute.'
                : 'Couldn’t load the board.'
            }
            onRetry={() => void board.refetch()}
            retrying={board.isFetching}
          />
        </div>
      ) : (
        <NetWorthBandSkeleton />
      )}
      <TodayList key={today} date={today} />
      <BillsChecklist
        month={monthOf(today)}
        today={today}
        comingUp={view ? view.comingUp.filter((item) => monthOf(item.dueDate) !== view.month) : []}
      />
      {failed ? null : view ? (
        <LimitsList
          limits={view.limits}
          leftToSpendMinor={view.leftToSpendMinor}
          currency={view.currency}
          month={view.month}
        />
      ) : (
        <LimitsSkeleton />
      )}
    </div>
  );
}
