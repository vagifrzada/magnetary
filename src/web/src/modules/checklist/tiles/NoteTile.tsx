import { CHECKLIST_TILES, type NoteTile } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { textOf, useT } from '../../../lib/i18n';
import { defineTile, type TileProps } from '../../types';
import { messages } from '../messages';

function NoteTileView({ data }: TileProps<NoteTile>) {
  const t = useT(messages);
  return (
    <TileFrame title={t.noteTitle} to="/checklist" tone="white">
      {data.excerpt === '' ? (
        <p className="mt-2 text-sm">{t.noNote}</p>
      ) : (
        <p className="mt-2 text-sm break-words whitespace-pre-line">
          {data.excerpt}
          {/* A line the server cut already ends with its own …. */}
          {data.more && !data.excerpt.endsWith('…') && '…'}
        </p>
      )}
    </TileFrame>
  );
}

export const noteTile = defineTile<NoteTile>({
  id: CHECKLIST_TILES.note,
  sameDay: true,
  get title() {
    return textOf({ en: 'Today’s note', az: 'Bu günün qeydi' });
  },
  order: 90,
  size: 'half',
  Component: NoteTileView,
});
