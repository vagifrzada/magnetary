import { CRYPTO_TILES, type CryptoTile } from '@board/shared';
import { loadRateBook } from '../money/public';
import type { TileProvider } from '../types';
import { cryptoUsdMinor, walletViews } from './service';

/**
 * The active wallets' total value and each one's return, in the display currency at today's rate. The total is the
 * summed USD converted once, as on the net worth tile, so the two agree to the cent.
 */
const walletsTile: TileProvider<CryptoTile> = {
  id: CRYPTO_TILES.wallets,
  async load({ db }, { today, currency }) {
    const rates = await loadRateBook(db);
    const wallets = await walletViews(db, rates, currency, today);
    const usdMinor = await cryptoUsdMinor(db);
    return {
      // Nothing to convert needs no rate, so a new wallet shows in AZN before the first rates arrive.
      totalMinor: usdMinor === 0 ? 0 : rates.convert(usdMinor, 'USD', currency, today),
      wallets: wallets.map((wallet) => ({ id: wallet.id, label: wallet.label, roiPct: wallet.roi.roiPct })),
    };
  },
};

export const CRYPTO_TILE_PROVIDERS: readonly TileProvider[] = [walletsTile];
