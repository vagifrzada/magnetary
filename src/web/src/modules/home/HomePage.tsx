import { LoadError } from '../../components/parts';
import { useCurrency } from '../../lib/currency';
import { useT } from '../../lib/i18n';
import { useToday } from '../../lib/useToday';
import { useHome } from './hooks';
import { messages } from './messages';
import { TileGrid } from './TileGrid';

/** Home: every module's tiles, loaded in one call. A tile that fails shows its own error and the rest carry on. */
export function HomePage() {
  const t = useT(messages);
  const { currency } = useCurrency();
  const { date: today } = useToday();
  const home = useHome(currency, today);
  const view = home.data;
  const failed = view === undefined && home.isError;

  return (
    <div>
      <h1 className="sr-only">{t.title}</h1>
      {failed ? (
        <LoadError message={t.loadFailed} onRetry={() => void home.refetch()} retrying={home.isFetching} />
      ) : (
        <TileGrid view={view} onRetry={() => void home.refetch()} retrying={home.isFetching} />
      )}
    </div>
  );
}
