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
      <button
        type="button"
        onClick={onRetry}
        disabled={retrying}
        className="mt-3 min-h-11 rounded-full border border-teal/60 px-4 text-sm font-semibold text-teal outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/10 disabled:opacity-60"
      >
        {retrying ? 'Trying…' : 'Try again'}
      </button>
    </TileFrame>
  );
}
