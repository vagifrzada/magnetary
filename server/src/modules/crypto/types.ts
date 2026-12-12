import type { Chain } from '@magnetary/shared';

export type Holding = {
  token: string;
  symbol: string;
  name: string;
  decimals: number;
  amountRaw: string;
  /** The token's icon, an https address from the provider; left out when it has none. */
  logo?: string;
};

/** A provider's icon address if it is a plain https URL of a sane length, else null: provider replies are untrusted. */
export function logoUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 1000 || !/^https:\/\/[^\s"'<>]+$/.test(value)) return null;
  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

export type ChainTransfer = {
  txId: string;
  seq: string;
  token: string;
  symbol: string;
  decimals: number;
  direction: 'in' | 'out';
  amountRaw: string;
  at: string;
};

export type HistoryPage = { transfers: ChainTransfer[]; cursor: string | null; done: boolean };

export interface ChainProvider {
  holdings(address: string, chain: Chain): Promise<Holding[]>;
  /**
   * One page of transfers, oldest first. `cursor` is opaque: the caller stores the one it gets back after every page
   * and passes it in next time. `done` means the provider has caught up to the chain head.
   */
  historyPage(address: string, chain: Chain, cursor: string | null): Promise<HistoryPage>;
}

/** A provider key is not set. The message is shown to the user as it is. */
export class MissingKeyError extends Error {}

/** A provider call failed. The message is shown to the user and never contains a key. */
export class ProviderError extends Error {}
