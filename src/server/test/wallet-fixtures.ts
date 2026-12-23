import type { Chain, WalletFamily } from '@magnetary/shared';
import { accounts, walletChains, walletTokens, wallets } from './support/schema';
import type { Db } from './support/db';
import { type loggedInAgent, TEST_EMAIL, testScope } from './helpers';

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

/**
 * A wallet with its account, one chain row and the given tokens, as a finished sync would leave it. It belongs to the
 * user with `email` (the test owner by default), who is created when missing.
 */
export async function seedWallet(
  db: Db,
  options: {
    email?: string;
    label?: string;
    family?: WalletFamily;
    address?: string;
    archived?: boolean;
    tokens?: TokenSeed[];
  } = {},
): Promise<string> {
  const {
    email = TEST_EMAIL,
    label = 'Main',
    family = 'solana',
    address = SOL_ADDRESS,
    archived = false,
    tokens = [],
  } = options;
  const { userId } = await testScope(email);
  const chain: Chain = family === 'solana' ? 'solana' : 'ethereum';
  const [account] = await db
    .insert(accounts)
    .values({
      userId,
      name: label,
      type: 'wallet',
      currency: 'USD',
      openingBalanceMinor: 0,
      openedOn: '2026-12-01',
      archived,
    })
    .returning({ id: accounts.id });
  const id = account!.id;
  await db.insert(wallets).values({ accountId: id, userId, family, address });
  await db.insert(walletChains).values({ walletId: id, userId, chain, status: 'ok' });
  if (tokens.length > 0) {
    await db.insert(walletTokens).values(
      tokens.map((t) => ({
        walletId: id,
        userId,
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

/** The worth of every wallet that is not archived, in USD cents. */
export async function cryptoUsdMinor(agent: Awaited<ReturnType<typeof loggedInAgent>>): Promise<number> {
  const res = await agent.get('/api/crypto/wallets?currency=USD');
  if (res.status !== 200) throw new Error(`Reading the wallets failed with ${res.status}: ${JSON.stringify(res.body)}`);
  return (res.body as { totalMinor: number }).totalMinor;
}
