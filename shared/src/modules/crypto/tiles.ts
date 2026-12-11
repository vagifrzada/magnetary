export const CRYPTO_TILES = { wallets: 'crypto-wallets' } as const;

export type CryptoTile = {
  totalMinor: number;
  /** Active wallets only; `roiPct` is a fraction (0.124 is 12.4 %), null when nothing ever came in. */
  wallets: { id: string; label: string; roiPct: number | null }[];
};
