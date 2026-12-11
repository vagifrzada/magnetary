import { CRYPTO_TILES, type CryptoTile } from '@board/shared';
import { loadRateBook } from '../money/public';
import type { TileProvider } from '../types';
import { walletViews } from './service';

/** The active wallets' total value and each one's return, in the display currency at today's rate. */
const walletsTile: TileProvider<CryptoTile> = {
  id: CRYPTO_TILES.wallets,
  async load({ db }, { today, currency }) {
    const wallets = await walletViews(db, await loadRateBook(db), currency, today);
    return {
      totalMinor: wallets.reduce((sum, wallet) => sum + wallet.valueMinor, 0),
      wallets: wallets.map((wallet) => ({ id: wallet.id, label: wallet.label, roiPct: wallet.roi.roiPct })),
    };
  },
};

export const CRYPTO_TILE_PROVIDERS: readonly TileProvider[] = [walletsTile];
