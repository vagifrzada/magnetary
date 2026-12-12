import { RETRY_PILL_CLASS } from '../../components/formControls';
import { TileFrame } from '../../components/Tile';
import { RATES_MISSING_ERROR } from '../../lib/sheetErrors';

type TileErrorProps = {
  title: string;
  /** The error code the server gave the tile. */
  error: string;
  onRetry: () => void;
  retrying: boolean;
};

/** A tile that could not load: its title, what went wrong, and a way to ask again. The other tiles are unaffected. */
export function TileError({ title, error, onRetry, retrying }: TileErrorProps) {
  return (
    <TileFrame title={title}>
      <p className="mt-2 text-sm text-ink">
        {error === 'rates_missing' ? RATES_MISSING_ERROR : 'Couldn’t load this tile.'}
      </p>
      <button type="button" onClick={onRetry} disabled={retrying} className={`mt-3 ${RETRY_PILL_CLASS}`}>
        {retrying ? 'Trying…' : 'Try again'}
      </button>
    </TileFrame>
  );
}
