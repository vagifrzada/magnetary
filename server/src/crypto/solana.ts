import type { Chain } from '@board/shared';
import { NATIVE_SYMBOL, NATIVE_TOKEN } from '@board/shared';
import { fetchJson, type Limiter } from './http';
import { MissingKeyError, ProviderError, type ChainProvider, type ChainTransfer, type Holding } from './types';

const MISSING_KEY = 'Add HELIUS_API_KEY to .env to sync Solana wallets.';
const SOL_DECIMALS = 9;
const ASSETS_PAGE_SIZE = 1000;
const HISTORY_PAGE_SIZE = 100;

const INTEGER_FIELDS = /("(?:balance|lamports|value)"\s*:\s*)(-?\d+)(?![\d.eE])/g;
const BALANCE_ARRAYS = /("(?:preBalances|postBalances)"\s*:\s*)\[([^\]]*)\]/g;

/**
 * `JSON.parse` for a Helius reply, with the integers that can pass 2^53 (token `balance`, `lamports`, `getBalance`'s
 * `value`, and the lamport balance arrays of a transaction) quoted first so they keep every digit.
 */
export function heliusParse(text: string): unknown {
  return JSON.parse(
    text
      .replace(INTEGER_FIELDS, '$1"$2"')
      .replace(
        BALANCE_ARRAYS,
        (_, head: string, items: string) => `${head}[${items.replace(/-?\d+(?![\d.eE])/g, '"$&"')}]`,
      ),
  );
}

type TokenBalance = { mint: string; owner?: string; uiTokenAmount: { amount: string; decimals: number } };

/** A transaction from `getTransactionsForAddress` with `transactionDetails: 'full'` and `encoding: 'jsonParsed'`. */
export type SolanaTx = {
  slot: number;
  blockTime: number | null;
  transaction: { signatures: string[]; message: { accountKeys: { pubkey: string }[] } };
  meta: {
    err: unknown;
    fee: number | string;
    preBalances: (number | string)[];
    postBalances: (number | string)[];
    preTokenBalances?: TokenBalance[];
    postTokenBalances?: TokenBalance[];
  } | null;
};

/**
 * What a successful transaction moved into or out of `address`: its SOL change and one entry per token mint, by
 * balance difference. The fee is added back when the wallet paid it, because gas is not a transfer.
 */
export function solanaLedger(tx: SolanaTx, address: string): ChainTransfer[] {
  const { meta, blockTime } = tx;
  if (!meta || meta.err != null || blockTime === null) return [];
  const txId = tx.transaction.signatures[0]!;
  const at = new Date(blockTime * 1000).toISOString();
  const entry = (token: string, symbol: string, decimals: number, delta: bigint): ChainTransfer[] =>
    delta === 0n
      ? []
      : [
          {
            txId,
            seq: token,
            token,
            symbol,
            decimals,
            direction: delta > 0n ? 'in' : 'out',
            amountRaw: (delta < 0n ? -delta : delta).toString(),
            at,
          },
        ];

  const keys = tx.transaction.message.accountKeys;
  const index = keys.findIndex((key) => key.pubkey === address);
  let nativeDelta = 0n;
  if (index >= 0) {
    nativeDelta = BigInt(meta.postBalances[index]!) - BigInt(meta.preBalances[index]!);
    if (index === 0) nativeDelta += BigInt(meta.fee);
  }

  const tokens = new Map<string, { delta: bigint; decimals: number }>();
  const add = (balances: TokenBalance[] | undefined, sign: 1n | -1n) => {
    for (const { mint, owner, uiTokenAmount } of balances ?? []) {
      if (owner !== address) continue;
      const known = tokens.get(mint) ?? { delta: 0n, decimals: uiTokenAmount.decimals };
      known.delta += sign * BigInt(uiTokenAmount.amount);
      tokens.set(mint, known);
    }
  };
  add(meta.postTokenBalances, 1n);
  add(meta.preTokenBalances, -1n);

  return [
    ...entry(NATIVE_TOKEN, NATIVE_SYMBOL.solana, SOL_DECIMALS, nativeDelta),
    ...[...tokens].flatMap(([mint, { delta, decimals }]) => entry(mint, '', decimals, delta)),
  ];
}

type Asset = {
  id: string;
  content?: { metadata?: { name?: string; symbol?: string } };
  token_info: { symbol?: string; balance: string; decimals: number };
};
type AssetsResult = { items: Asset[]; nativeBalance?: { lamports: string } };
type HistoryResult = { data: SolanaTx[]; paginationToken: string | null };

export type SolanaProviderDeps = {
  fetchImpl: typeof fetch;
  rpcUrl: string;
  apiKey: string | null;
  /** Spaces the DAS calls (`searchAssets`). */
  dasLimiter: Limiter;
  /** Spaces the standard RPC calls. */
  rpcLimiter: Limiter;
};

export function createSolanaProvider({
  fetchImpl,
  rpcUrl,
  apiKey,
  dasLimiter,
  rpcLimiter,
}: SolanaProviderDeps): ChainProvider {
  const requireKey = (): string => {
    if (apiKey === null) throw new MissingKeyError(MISSING_KEY);
    return apiKey;
  };

  async function call<T>(method: string, params: unknown, limiter: Limiter): Promise<T> {
    const key = requireKey();
    const body = (await fetchJson(
      fetchImpl,
      `${rpcUrl}/?api-key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      },
      { limiter, parse: heliusParse },
    )) as { result?: T; error?: { message?: string } };
    if (body.error) {
      const reason = String(body.error.message ?? 'no reason given')
        .split(key)
        .join('…');
      throw new ProviderError(`Helius refused the request: ${reason}`);
    }
    if (body.result == null) throw new ProviderError('Helius sent a reply without a result.');
    return body.result;
  }

  async function holdings(address: string, _chain: Chain): Promise<Holding[]> {
    const assets: Asset[] = [];
    let lamports: string | undefined;
    for (let page = 1; ; page++) {
      const result = await call<AssetsResult>(
        'searchAssets',
        {
          ownerAddress: address,
          tokenType: 'fungible',
          page,
          limit: ASSETS_PAGE_SIZE,
          options: { showNativeBalance: true },
        },
        dasLimiter,
      );
      if (page === 1) lamports = result.nativeBalance?.lamports;
      assets.push(...result.items);
      if (result.items.length < ASSETS_PAGE_SIZE) break;
    }
    // Whether the server honours `showNativeBalance` is unverified, so ask for the balance directly when it is missing.
    lamports ??= (await call<{ value: string }>('getBalance', [address], rpcLimiter)).value;

    const sol: Holding[] =
      BigInt(lamports) === 0n
        ? []
        : [
            {
              token: NATIVE_TOKEN,
              symbol: NATIVE_SYMBOL.solana,
              name: 'Solana',
              decimals: SOL_DECIMALS,
              amountRaw: BigInt(lamports).toString(),
            },
          ];
    return [
      ...sol,
      ...assets.map((asset) => ({
        token: asset.id,
        symbol: asset.token_info.symbol ?? asset.content?.metadata?.symbol ?? '',
        name: asset.content?.metadata?.name ?? '',
        decimals: asset.token_info.decimals,
        amountRaw: String(asset.token_info.balance),
      })),
    ];
  }

  async function historyPage(address: string, _chain: Chain, cursor: string | null) {
    requireKey();
    const filters: Record<string, unknown> = { status: 'any', tokenAccounts: 'balanceChanged' };
    const config: Record<string, unknown> = {
      transactionDetails: 'full',
      encoding: 'jsonParsed',
      maxSupportedTransactionVersion: 0,
      sortOrder: 'asc',
      limit: HISTORY_PAGE_SIZE,
      filters,
    };
    if (cursor?.startsWith('page:')) config.paginationToken = cursor.slice('page:'.length);
    else if (cursor?.startsWith('slot:') && /^slot:\d+$/.test(cursor)) filters.slot = { gt: Number(cursor.slice(5)) };
    else if (cursor !== null)
      throw new ProviderError('The sync position for this wallet isn’t one Solana can resume from.');

    const { data, paginationToken } = await call<HistoryResult>(
      'getTransactionsForAddress',
      [address, config],
      rpcLimiter,
    );
    const transfers = data.flatMap((tx) => solanaLedger(tx, address));
    if (paginationToken) return { transfers, cursor: `page:${paginationToken}`, done: false };
    const last = data.at(-1);
    return { transfers, cursor: last ? `slot:${last.slot}` : cursor, done: true };
  }

  return { holdings, historyPage };
}
