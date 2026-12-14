import { HOME_TILES, type ClockTile } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { useNow } from '../../../lib/useNow';
import { defineTile, type TileProps } from '../../types';
import { clockParts } from '../clock';

/**
 * The big clock: the time in the app's zone with the seconds ticking beside it, and the full date under it. The figures
 * are not money, so privacy mode leaves them readable (`num-public`).
 */
function ClockTileView({ data }: TileProps<ClockTile>) {
  const { hourMinute, second, date } = clockParts(useNow(), data.timeZone);

  return (
    <TileFrame title="Clock" tone="butter" hideTitle className="flex flex-col justify-center">
      <p className="num num-public flex items-baseline gap-1.5 leading-none font-extrabold">
        <span className="text-[64px] tracking-tight xl:text-[84px]">{hourMinute}</span>
        <span className="text-[26px] text-ink/72 xl:text-[32px]">{second}</span>
      </p>
      <p className="mt-2 text-[17px] font-semibold">{date}</p>
    </TileFrame>
  );
}

export const clockTile = defineTile<ClockTile>({
  id: HOME_TILES.clock,
  title: 'Clock',
  order: 22,
  size: 'wide',
  Component: ClockTileView,
});
