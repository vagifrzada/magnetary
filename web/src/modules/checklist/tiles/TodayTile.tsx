import { CHECKLIST_TILES, type TodayTile } from '@board/shared';
import { Link } from 'react-router';
import { CheckRow } from '../../../components/CheckRow';
import { TileFrame } from '../../../components/Tile';
import { useToast } from '../../../components/Toast';
import { formatDay } from '../../../lib/format';
import { defineTile, type TileProps } from '../../types';
import { useToggleTileItem } from '../hooks';

/** How many to-dos the tile lists before it links to the rest. */
const SHOWN = 8;

function TodayTileView({ data }: TileProps<TodayTile>) {
  const toggle = useToggleTileItem();
  const toast = useToast();
  const shown = data.items.slice(0, SHOWN);
  const done = data.items.filter((item) => item.done).length;

  return (
    <TileFrame
      title={data.items.length === 0 ? 'Today' : `Today, ${done} of ${data.items.length} done`}
      to="/checklist"
      tone="butter"
    >
      {data.items.length === 0 ? (
        <p className="mt-2 text-sm">No to-dos yet. Add one on the Checklist page.</p>
      ) : (
        <>
          <ul className="-mx-2 mt-2">
            {shown.map((item) => (
              // Above the tile's stretched link, so a tap on a row ticks it instead of opening the page.
              <li key={item.id} className="relative z-10">
                <CheckRow
                  checked={item.done}
                  label={item.text}
                  tag={item.carriedFrom ? `from ${formatDay(item.carriedFrom)}` : undefined}
                  onToggle={() =>
                    toggle.mutate(
                      { id: item.id, done: !item.done, date: data.date },
                      { onError: () => toast('Couldn’t update the to-do. Try again.') },
                    )
                  }
                />
              </li>
            ))}
          </ul>
          {data.items.length > SHOWN && (
            <Link
              to="/checklist"
              className="relative z-10 -mb-3 inline-flex min-h-11 items-center text-sm font-semibold underline outline-offset-2 focus-visible:outline-2 focus-visible:outline-current"
            >
              {`See all ${data.items.length}`}
            </Link>
          )}
        </>
      )}
    </TileFrame>
  );
}

export const todayTile = defineTile<TodayTile>({
  id: CHECKLIST_TILES.today,
  title: 'Today',
  order: 30,
  size: 'tall',
  Component: TodayTileView,
});
