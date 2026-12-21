import { CHECKLIST_TILES, type StreakTile } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { halfTileFigureSize } from '../../../lib/figureSize';
import { textOf, useT } from '../../../lib/i18n';
import { defineTile, type TileProps } from '../../types';
import { messages } from '../messages';

/** How many habits the tile lists under the leading one. */
const MORE = 3;

/** The longest current habit streak as the figure, then the next few habits with theirs. */
function StreakTileView({ data }: TileProps<StreakTile>) {
  const t = useT(messages);
  const [lead, ...rest] = data.habits;

  return (
    <TileFrame title={t.streakTitle} to="/checklist/stats">
      {lead === undefined ? (
        <p className="mt-2 text-sm">{t.noStreaksYet}</p>
      ) : (
        <>
          <p className={`num num-public mt-1 leading-tight font-extrabold ${halfTileFigureSize(String(lead.current))}`}>
            {t.streakDays(lead.current)}
          </p>
          <p className="truncate text-sm font-semibold">{lead.text}</p>
          <p className="num num-public text-xs text-ink/72">{t.streakBest(lead.best)}</p>
          {rest.length > 0 && (
            <ul className="mt-2 flex flex-col gap-0.5 text-sm">
              {rest.slice(0, MORE).map((habit) => (
                <li key={habit.templateItemId} className="flex items-baseline justify-between gap-2">
                  <span className="truncate">{habit.text}</span>
                  <span className="num num-public shrink-0 font-semibold">{habit.current}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </TileFrame>
  );
}

export const streakTile = defineTile<StreakTile>({
  id: CHECKLIST_TILES.streak,
  get title() {
    return textOf({ en: 'Streak', az: 'Seriya' });
  },
  order: 35,
  size: 'half',
  Component: StreakTileView,
});
