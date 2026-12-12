import type { Chain, WalletFamily } from '@magnetary/shared';
import { accounts, walletChains, walletTokens, wallets } from '../src/db/schema';
import type { Db } from '../src/db/client';

export const SOL_ADDRESS = 'DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKK';
export const ETH_ADDRESS = '0xde0b295669a9fd93d5f28d9ec85e40f4cb697bae';

type TokenSeed = {
  token: string;
  symbol: string;
  chain?: Chain;
  amountRaw?: string;
  decimals?: number;
  priceUsd?: number | null;
  valueUsdMinor?: number | null;
};

/** A wallet with its account, one chain row and the given tokens, as a finished sync would leave it. */
export async function seedWallet(
  db: Db,
  options: { label?: string; family?: WalletFamily; address?: string; archived?: boolean; tokens?: TokenSeed[] } = {},
): Promise<string> {
  const { label = 'Main', family = 'solana', address = SOL_ADDRESS, archived = false, tokens = [] } = options;
  const chain: Chain = family === 'solana' ? 'solana' : 'ethereum';
  const [account] = await db
    .insert(accounts)
    .values({ name: label, type: 'wallet', currency: 'USD', openingBalanceMinor: 0, openedOn: '2026-12-01', archived })
    .returning({ id: accounts.id });
  const id = account!.id;
  await db.insert(wallets).values({ accountId: id, family, address });
  await db.insert(walletChains).values({ walletId: id, chain, status: 'ok' });
  if (tokens.length > 0) {
    await db.insert(walletTokens).values(
      tokens.map((t) => ({
        walletId: id,
        chain,
        name: t.symbol,
        amountRaw: '1000000',
        decimals: 6,
        priceUsd: null,
        valueUsdMinor: null,
        ...t,
      })),
    );
  }
  return id;
}
