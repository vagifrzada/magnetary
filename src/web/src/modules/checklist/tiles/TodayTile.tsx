import { CHECKLIST_TILES, type TodayTile } from '@magnetary/shared';
import { Link } from 'react-router';
import { CheckRow } from '../../../components/CheckRow';
import { TileFrame } from '../../../components/Tile';
import { formatDay } from '../../../lib/format';
import { textOf, useT } from '../../../lib/i18n';
import { defineTile, type TileProps } from '../../types';
import { useToggleTileItem } from '../hooks';
import { messages } from '../messages';

/** How many to-dos the tile lists before it links to the rest. */
const SHOWN = 8;

function TodayTileView({ data }: TileProps<TodayTile>) {
  const t = useT(messages);
  const toggle = useToggleTileItem();
  const shown = data.items.slice(0, SHOWN);
  const done = data.items.filter((item) => item.done).length;

  return (
    <TileFrame
      title={data.items.length === 0 ? t.todayTitle : t.todayProgress(done, data.items.length)}
      to="/checklist"
      tone="butter"
    >
      {data.items.length === 0 ? (
        <p className="mt-2 text-sm">{t.noTodosYet}</p>
      ) : (
        <>
          <ul className="-mx-2 mt-2">
            {shown.map((item) => (
              // Above the tile's stretched link, so a tap on a row ticks it instead of opening the page.
              <li key={item.id} className="relative z-10">
                <CheckRow
                  checked={item.done}
                  label={item.text}
                  tag={item.carriedFrom ? t.from(formatDay(item.carriedFrom)) : undefined}
                  meta={
                    item.subItems?.length
                      ? `${item.subItems.filter((sub) => sub.done).length}/${item.subItems.length}`
                      : undefined
                  }
                  onToggle={() => toggle.mutate({ id: item.id, done: !item.done, date: data.date, text: item.text })}
                />
              </li>
            ))}
          </ul>
          {data.items.length > SHOWN && (
            <Link
              to="/checklist"
              className="relative z-10 -mb-3 inline-flex min-h-11 items-center text-sm font-semibold underline outline-offset-2 focus-visible:outline-2 focus-visible:outline-current"
            >
              {t.seeAll(data.items.length)}
            </Link>
          )}
        </>
      )}
    </TileFrame>
  );
}

export const todayTile = defineTile<TodayTile>({
  id: CHECKLIST_TILES.today,
  sameDay: true,
  get title() {
    return textOf({ en: 'Today', az: 'Bu gün' });
  },
  order: 30,
  size: 'tall',
  Component: TodayTileView,
});
