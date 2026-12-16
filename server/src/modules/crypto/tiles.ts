import { CRYPTO_TILES, type CryptoTile } from '@magnetary/shared';
import { loadRateBook } from '../money/public';
import type { TileProvider } from '../types';
import { cryptoTotalMinor, walletViews } from './service';

/**
 * The active wallets' total value and each one's return, in the display currency at today's rate. The total is the
 * summed USD converted once, as on the net worth tile, so the two agree to the cent.
 */
const walletsTile: TileProvider<CryptoTile> = {
  id: CRYPTO_TILES.wallets,
  async load({ db }, { today, currency, scope }) {
    const rates = await loadRateBook(db);
    const wallets = await walletViews(scope, rates, currency, today);
    return {
      totalMinor: await cryptoTotalMinor(scope, rates, currency, today),
      wallets: wallets.map((wallet) => ({ id: wallet.id, label: wallet.label, roiPct: wallet.roi.roiPct })),
    };
  },
};

export const CRYPTO_TILE_PROVIDERS: readonly TileProvider[] = [walletsTile];
