import { LoadError } from '../../components/parts';
import { useCurrency } from '../../lib/currency';
import { useToday } from '../../lib/useToday';
import { useHome } from './hooks';
import { TileGrid } from './TileGrid';

/** Home: every module's tiles, loaded in one call. A tile that fails shows its own error and the rest carry on. */
export function HomePage() {
  const { currency } = useCurrency();
  const { date: today } = useToday();
  const home = useHome(currency, today);
  const view = home.data;
  const failed = view === undefined && home.isError;

  return (
    <div>
      <h1 className="sr-only">Home</h1>
      {failed ? (
        <LoadError message="Couldn’t load Home." onRetry={() => void home.refetch()} retrying={home.isFetching} />
      ) : (
        <TileGrid view={view} onRetry={() => void home.refetch()} retrying={home.isFetching} />
      )}
    </div>
  );
}
