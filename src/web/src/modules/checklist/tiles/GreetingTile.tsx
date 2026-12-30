import { CHECKLIST_TILES, type GreetingTile } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { useT, textOf } from '../../../lib/i18n';
import { useMe } from '../../../lib/me';
import { zoneHour } from '../../../lib/today';
import { defineTile, type TileProps } from '../../types';
import { greeting } from '../greeting';
import { messages } from '../messages';

function GreetingTileView({ data }: TileProps<GreetingTile>) {
  const t = useT(messages);
  const { name } = useMe();
  const { hello, line } = greeting(zoneHour(), data.open, data.total, name.split(/\s+/)[0]!);

  return (
    <TileFrame title={t.greetingTitle} tone="plain" hideTitle className="p-1!">
      <p className="text-[30px] leading-[1.02] font-extrabold">
        <span className="block">{hello}</span>
        <span className="block">{line}</span>
      </p>
    </TileFrame>
  );
}

export const greetingTile = defineTile<GreetingTile>({
  id: CHECKLIST_TILES.greeting,
  sameDay: true,
  get title() {
    return textOf({ en: 'Greeting', az: 'Salamlama' });
  },
  order: 10,
  size: 'wide',
  Component: GreetingTileView,
});
