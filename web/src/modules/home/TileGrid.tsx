import type { HomeView } from '@magnetary/shared';
import { useSettings } from '../../lib/me';
import { placeTiles, tileSpecs, useModules } from '../context';
import type { TileSize } from '../types';
import { TileBoundary } from './TileBoundary';
import { TileError } from './TileError';

/** What a tile's size means in the grid (two columns on a phone, four on a desktop). */
const CELL: Record<TileSize, string> = {
  wide: 'col-span-2',
  half: '',
  tall: 'row-span-2',
  hero: 'col-span-2 lg:col-start-3 lg:row-span-2 lg:row-start-1',
  panel: 'col-span-2 lg:row-span-2',
};

const PLACEHOLDER_HEIGHT: Record<TileSize, string> = {
  wide: 'h-36',
  half: 'h-32',
  tall: 'h-64',
  hero: 'h-36 lg:h-auto',
  panel: 'h-56 lg:h-auto',
};

type TileGridProps = {
  /** Undefined while Home loads: plain white tiles hold each place. */
  view: HomeView | undefined;
  onRetry: () => void;
  retrying: boolean;
};

/** Every registered tile the server answered for and the person has not turned off, in their order, each in its own cell. */
export function TileGrid({ view, onRetry, retrying }: TileGridProps) {
  const { hidden, order } = useSettings().settings.home;
  const specs = placeTiles(tileSpecs(useModules()), order).filter((spec) => !hidden.some((id) => id === spec.id));

  return (
    <div
      aria-busy={view === undefined || undefined}
      className="grid grid-cols-2 gap-2.5 lg:grid-flow-dense lg:grid-cols-4 lg:gap-4"
    >
      {view === undefined
        ? specs.map(({ id, size }) => (
            <div
              key={id}
              data-tile-placeholder=""
              aria-hidden="true"
              className={`rounded-[26px] bg-white ${CELL[size]} ${PLACEHOLDER_HEIGHT[size]}`}
            />
          ))
        : specs.flatMap(({ id, title, size, Component }) => {
            const result = view.tiles[id];
            if (result === undefined) return [];
            return (
              <div key={id} className={`min-w-0 ${CELL[size]}`}>
                {result.ok ? (
                  <TileBoundary title={title} data={result.data} onRetry={onRetry} retrying={retrying}>
                    <Component data={result.data} currency={view.currency} today={view.today} />
                  </TileBoundary>
                ) : (
                  <TileError title={title} error={result.error} onRetry={onRetry} retrying={retrying} />
                )}
              </div>
            );
          })}
    </div>
  );
}
