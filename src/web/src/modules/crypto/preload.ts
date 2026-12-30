import type { Preload } from '../types';
import { walletQuery, walletsQuery } from './hooks';

/** The wallets and each one's page, without its insights, which can take the server a long time. */
export const preload: Preload = async ({ client, currency }) => {
  const { wallets } = await client.fetchQuery(walletsQuery(currency));
  return wallets.filter((wallet) => !wallet.archived).map((wallet) => walletQuery(wallet.id, currency));
};
