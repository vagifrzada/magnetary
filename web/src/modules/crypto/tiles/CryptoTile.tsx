import { CRYPTO_TILES, formatMoney, type CryptoTile } from '@magnetary/shared';
import { RollingNumber } from '../../../components/RollingNumber';
import { TileFrame } from '../../../components/Tile';
import { halfTileFigureSize } from '../../../lib/figureSize';
import { formatSignedPercent } from '../../../lib/format';
import { textOf, useT } from '../../../lib/i18n';
import { defineTile, type TileProps } from '../../types';
import { messages } from './messages';

/** How many wallets the tile lists before it counts the rest. */
const SHOWN = 3;

/** A wallet's return: green on a gain, red on a loss, a dash when nothing ever came in. */
function Roi({ roiPct }: { roiPct: number | null }) {
  if (roiPct === null) return <span className="num shrink-0 font-bold text-white/75">—</span>;
  return (
    <span className={`num shrink-0 font-bold ${roiPct < 0 ? 'text-loss' : 'text-gain'}`}>
      {formatSignedPercent(roiPct)}
    </span>
  );
}

function CryptoTileView({ data, currency }: TileProps<CryptoTile>) {
  const t = useT(messages);
  const shown = data.wallets.slice(0, SHOWN);
  const more = data.wallets.length - shown.length;

  return (
    <TileFrame title={t.crypto} to="/accounts" tone="ink">
      {data.wallets.length === 0 ? (
        <p className="mt-2 text-sm text-white/75">{t.empty}</p>
      ) : (
        <>
          <RollingNumber
            minor={data.totalMinor}
            currency={currency}
            className={`mt-1 block leading-none font-extrabold tracking-[-0.02em] ${halfTileFigureSize(formatMoney(data.totalMinor, currency))}`}
          />
          <ul className="mt-3 flex flex-col gap-1.5 text-xs">
            {shown.map((wallet) => (
              <li key={wallet.id} className="flex items-baseline justify-between gap-2">
                <span className="truncate text-white/75">{wallet.label}</span>
                <Roi roiPct={wallet.roiPct} />
              </li>
            ))}
          </ul>
          {more > 0 && <p className="mt-1.5 text-xs text-white/75">{t.more(more)}</p>}
        </>
      )}
    </TileFrame>
  );
}

export const cryptoTile = defineTile<CryptoTile>({
  id: CRYPTO_TILES.wallets,
  get title() {
    return textOf({ en: 'Crypto', az: 'Kripto' });
  },
  order: 80,
  size: 'half',
  Component: CryptoTileView,
});
