import { QUOTES_TILES, type QuoteTile } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { textOf, useT } from '../../../lib/i18n';
import { defineTile, type TileProps } from '../../types';
import { messages } from '../messages';

/** Today's quote under the greeting, with who said it. No attribution link: the owner doesn't want one. */
function QuoteTileView({ data: { quote } }: TileProps<QuoteTile>) {
  const t = useT(messages);
  return (
    <TileFrame title={t.title} tone="plain" hideTitle className="p-1!">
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
        <p className="text-sm text-ink/72">{t.onItsWay}</p>
      )}
    </TileFrame>
  );
}

export const quoteTile = defineTile<QuoteTile>({
  id: QUOTES_TILES.today,
  get title() {
    return textOf({ en: 'Quote of the day', az: 'Günün sitatı' });
  },
  order: 15,
  size: 'wide',
  Component: QuoteTileView,
});
