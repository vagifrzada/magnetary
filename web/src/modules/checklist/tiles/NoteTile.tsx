import { CHECKLIST_TILES, type NoteTile } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { defineTile, type TileProps } from '../../types';

function NoteTileView({ data }: TileProps<NoteTile>) {
  return (
    <TileFrame title="Today’s note" to="/checklist" tone="white">
      {data.excerpt === '' ? (
        <p className="mt-2 text-sm">No note yet. Write one on the Checklist page.</p>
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
  title: 'Today’s note',
  order: 90,
  size: 'half',
  Component: NoteTileView,
});
