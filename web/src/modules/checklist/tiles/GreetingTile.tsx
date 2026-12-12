import { CHECKLIST_TILES, type GreetingTile } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { bakuHour } from '../../../lib/today';
import { defineTile, type TileProps } from '../../types';
import { greeting } from '../greeting';

function GreetingTileView({ data }: TileProps<GreetingTile>) {
  const { hello, line } = greeting(bakuHour(), data.open, data.total);

  return (
    <TileFrame title="Greeting" tone="plain" hideTitle className="p-1!">
      <p className="text-[30px] leading-[1.02] font-extrabold">
        <span className="block">{hello}</span>
        <span className="block">{line}</span>
      </p>
    </TileFrame>
  );
}

export const greetingTile = defineTile<GreetingTile>({
  id: CHECKLIST_TILES.greeting,
  title: 'Greeting',
  order: 10,
  size: 'wide',
  Component: GreetingTileView,
});
