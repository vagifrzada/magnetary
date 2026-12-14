import { QUOTES_TILES, type QuoteTile } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { defineTile, type TileProps } from '../../types';

/** Today's quote under the greeting, with who said it. No attribution link: the owner doesn't want one. */
function QuoteTileView({ data: { quote } }: TileProps<QuoteTile>) {
  return (
    <TileFrame title="Quote of the day" tone="plain" hideTitle className="p-1!">
      {quote ? (
        <figure>
          <blockquote className="text-[17px] leading-snug font-semibold text-ink">
            <span aria-hidden="true" className="mr-0.5 text-teal">
              “
            </span>
            {quote.text}
            <span aria-hidden="true" className="text-teal">
              ”
            </span>
          </blockquote>
          <figcaption className="mt-1.5 text-sm text-ink/72">{quote.author}</figcaption>
        </figure>
      ) : (
        <p className="text-sm text-ink/72">Today’s quote is on its way.</p>
      )}
    </TileFrame>
  );
}

export const quoteTile = defineTile<QuoteTile>({
  id: QUOTES_TILES.today,
  title: 'Quote of the day',
  order: 15,
  size: 'wide',
  Component: QuoteTileView,
});
