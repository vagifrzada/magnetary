import { CHAIN_NAMES, NATIVE_SYMBOL, NATIVE_TOKEN, type Chain, type EvmChain } from '@magnetary/shared';
import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { fetchJson, type Limiter } from './http';
import { tokenMeta } from './schema';
import { logoUrl, MissingKeyError, ProviderError, type ChainProvider, type ChainTransfer, type Holding } from './types';

const MISSING_KEY = 'Add ALCHEMY_API_KEY to .env to sync Ethereum wallets.';
const NATIVE_DECIMALS = 18;
const BALANCES_PAGE_SIZE = 100;
const HISTORY_PAGE_SIZE = '0x3e8';
const MAX_DECIMALS = 255;

export const ALCHEMY_SLUG: Record<EvmChain, string> = { ethereum: 'eth-mainnet' };

const HEX = /^0x[0-9a-fA-F]*$/;
const HEX_NUMBER = /^0x[0-9a-fA-F]+$/;

/** A hex string from Alchemy as a bigint. `0x` alone is zero, which some contracts answer for a balance. */
function hexToBigInt(value: unknown, what: string): bigint {
  if (typeof value !== 'string' || !HEX.test(value)) throw new ProviderError(`Alchemy sent a ${what} that isn’t hex.`);
  return value === '0x' ? 0n : BigInt(value);
}

const toHex = (value: bigint): string => `0x${value.toString(16)}`;

/** Postgres text cannot hold a NUL character, and a token’s own name or symbol can contain one. */
const withoutNul = (text: string): string => text.replace(/\u0000/g, '');

/** The decimals a row reports, or `undefined` when it has none, isn’t hex, or is outside 0 to `MAX_DECIMALS`. */
function decimalsOf(value: unknown): number | undefined {
  if (typeof value !== 'string' || !HEX_NUMBER.test(value)) return undefined;
  const decimals = BigInt(value);
  return decimals <= BigInt(MAX_DECIMALS) ? Number(decimals) : undefined;
}

/** Alchemy answered, but with an error or an empty result: the call itself worked, so the reply may be skipped. */
class RefusedError extends ProviderError {}

/** One row of `alchemy_getAssetTransfers`, with the fields this app reads. `value` is left out: it is a JS number. */
export type AssetTransfer = {
  category: string;
  blockNum: string;
  hash: string;
  uniqueId: string;
  from: string;
  to: string | null;
  asset?: string | null;
  rawContract: { value?: string | null; address?: string | null; decimal?: string | null };
  metadata?: { blockTimestamp?: string };
};

/**
 * What the wallet received or sent in `transfers`, one entry per row. Gas is not here: it never counts toward ROI.
 * `decimalsByToken` supplies the decimals of ERC-20 contracts whose rows carry none. Rows with no known decimals,
 * no time, no amount, a zero amount, or the wallet on both ends (or neither) give no entry.
 */
export function evmLedger(
  transfers: AssetTransfer[],
  address: string,
  chain: Chain,
  decimalsByToken: ReadonlyMap<string, number> = new Map(),
): ChainTransfer[] {
  const self = address.toLowerCase();
  return transfers.flatMap((transfer) => {
    const from = transfer.from.toLowerCase();
    const to = transfer.to?.toLowerCase();
    if (from === to || (from !== self && to !== self)) return [];
    const native = transfer.category === 'external' || transfer.category === 'internal';
    if (!native && transfer.category !== 'erc20') return [];
    const { value, address: contract, decimal } = transfer.rawContract;
    const token = native ? NATIVE_TOKEN : contract?.toLowerCase();
    const at = transfer.metadata?.blockTimestamp;
    if (!token || value == null || !at) return [];
    const amount = hexToBigInt(value, 'transfer amount');
    if (amount === 0n) return [];
    const decimals = native ? NATIVE_DECIMALS : (decimalsOf(decimal) ?? decimalsByToken.get(token));
    if (decimals === undefined) return [];
    return [
      {
        txId: transfer.hash,
        seq: transfer.uniqueId,
        token,
        symbol: native ? NATIVE_SYMBOL[chain] : withoutNul(transfer.asset ?? ''),
        decimals,
        direction: from === self ? 'out' : 'in',
        amountRaw: amount.toString(),
        at,
      },
    ];
  });
}

type TokenInfo = { symbol: string; name: string; decimals: number; logo?: string };
type TokenBalancesResult = {
  pageKey?: string | null;
  tokenBalances: { contractAddress: string; tokenBalance?: string | null; error?: string | null }[];
};
type TransfersResult = { pageKey?: string | null; transfers: AssetTransfer[] };

function isTransfer(value: unknown): value is AssetTransfer {
  const row = value as Partial<AssetTransfer> | null;
  return (
    typeof row === 'object' &&
    row !== null &&
    typeof row.hash === 'string' &&
    typeof row.uniqueId === 'string' &&
    typeof row.from === 'string' &&
    typeof row.blockNum === 'string' &&
    typeof row.rawContract === 'object' &&
    row.rawContract !== null
  );
}

/** Where a history run stands: the block it targets and the next block to read from for each direction. */
type Position = { head: bigint; out: bigint; in: bigint };

function parsePosition(cursor: string): Position {
  try {
    const parsed = JSON.parse(cursor) as Record<string, unknown>;
    const fields = [parsed.head, parsed.out, parsed.in];
    if (fields.every((field) => typeof field === 'string' && HEX_NUMBER.test(field))) {
      return {
        head: BigInt(parsed.head as string),
        out: BigInt(parsed.out as string),
        in: BigInt(parsed.in as string),
      };
    }
  } catch {
    // Not JSON: refused below.
  }
  throw new ProviderError('The sync position for this wallet isn’t one Ethereum can resume from.');
}

const finished = (position: Position): boolean => position.out > position.head && position.in > position.head;

const cursorOf = (position: Position): string =>
  JSON.stringify({ head: toHex(position.head), out: toHex(position.out), in: toHex(position.in) });

export type EvmProviderDeps = {
  fetchImpl: typeof fetch;
  /** The Alchemy base URL with `{slug}` where the chain goes, without the key: `https://{slug}.g.alchemy.com/v2`. */
  urlTemplate: string;
  apiKey: string | null;
  /** Caches token names and decimals. */
  db: Db;
  /** Spaces `alchemy_getAssetTransfers`. */
  transfersLimiter: Limiter;
  /** Spaces every other call. */
  rpcLimiter: Limiter;
};

export function createEvmProvider({
  fetchImpl,
  urlTemplate,
  apiKey,
  db,
  transfersLimiter,
  rpcLimiter,
}: EvmProviderDeps): ChainProvider {
  const requireKey = (): string => {
    if (apiKey === null) throw new MissingKeyError(MISSING_KEY);
    return apiKey;
  };

  async function call<T>(chain: Chain, method: string, params: unknown, limiter: Limiter): Promise<T> {
    const key = requireKey();
    const slug = ALCHEMY_SLUG[chain as EvmChain];
    if (slug === undefined) throw new ProviderError(`${CHAIN_NAMES[chain]} isn’t an Ethereum-style chain.`);
    const body = (await fetchJson(
      fetchImpl,
      `${urlTemplate.replace('{slug}', slug)}/${key}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      },
      { limiter },
    )) as { result?: T; error?: { message?: string } };
    if (body.error) {
      const reason = String(body.error.message ?? 'no reason given')
        .split(key)
        .join('…');
      throw new RefusedError(`Alchemy refused the request: ${reason}`);
    }
    if (body.result == null) throw new RefusedError('Alchemy sent a reply without a result.');
    return body.result;
  }

  /**
   * Name, symbol and decimals of each contract: from `token_meta` when it is there, else from Alchemy, which is then
   * stored. A contract that Alchemy refuses or that reports no usable decimals is left out of the answer and is not
   * stored. Any other failure, such as an HTTP error, fails the call.
   */
  async function tokenInfo(chain: Chain, contracts: string[]): Promise<Map<string, TokenInfo>> {
    const wanted = [...new Set(contracts)];
    const known = new Map<string, TokenInfo>();
    if (wanted.length === 0) return known;
    const rows = await db
      .select()
      .from(tokenMeta)
      .where(and(eq(tokenMeta.chain, chain), inArray(tokenMeta.token, wanted)));
    for (const { token, symbol, name, decimals, logo } of rows)
      known.set(token, { symbol, name, decimals, ...(logo ? { logo } : {}) });
    for (const contract of wanted) {
      if (known.has(contract)) continue;
      let meta: { name?: unknown; symbol?: unknown; decimals?: unknown; logo?: unknown };
      try {
        meta = await call(chain, 'alchemy_getTokenMetadata', [contract], rpcLimiter);
      } catch (error) {
        if (error instanceof RefusedError) continue;
        throw error;
      }
      const { decimals } = meta;
      if (typeof decimals !== 'number' || !Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DECIMALS)
        continue;
      const logo = logoUrl(meta.logo);
      const info: TokenInfo = {
        symbol: typeof meta.symbol === 'string' ? withoutNul(meta.symbol) : '',
        name: typeof meta.name === 'string' ? withoutNul(meta.name) : '',
        decimals,
        ...(logo ? { logo } : {}),
      };
      await db
        .insert(tokenMeta)
        .values({ chain, token: contract, ...info })
        .onConflictDoNothing();
      known.set(contract, info);
    }
    return known;
  }

  async function holdings(address: string, chain: Chain): Promise<Holding[]> {
    requireKey();
    const balance = hexToBigInt(
      await call<unknown>(chain, 'eth_getBalance', [address, 'latest'], rpcLimiter),
      'balance',
    );

    const owned: { contract: string; amount: bigint }[] = [];
    let pageKey: string | null | undefined;
    do {
      const result = await call<TokenBalancesResult>(
        chain,
        'alchemy_getTokenBalances',
        [address, 'erc20', { maxCount: BALANCES_PAGE_SIZE, pageKey: pageKey || undefined }],
        rpcLimiter,
      );
      if (!Array.isArray(result.tokenBalances)) throw new ProviderError('Alchemy sent a reply without token balances.');
      for (const { contractAddress, tokenBalance } of result.tokenBalances) {
        // An entry that failed on Alchemy’s side has an `error` and no balance.
        if (typeof contractAddress !== 'string' || tokenBalance == null) continue;
        const amount = hexToBigInt(tokenBalance, 'token balance');
        if (amount > 0n) owned.push({ contract: contractAddress.toLowerCase(), amount });
      }
      pageKey = result.pageKey;
    } while (pageKey);

    const info = await tokenInfo(
      chain,
      owned.map(({ contract }) => contract),
    );
    const native: Holding[] =
      balance === 0n
        ? []
        : [
            {
              token: NATIVE_TOKEN,
              symbol: NATIVE_SYMBOL[chain],
              name: CHAIN_NAMES[chain],
              decimals: NATIVE_DECIMALS,
              amountRaw: balance.toString(),
            },
          ];
    const tokens = owned.flatMap(({ contract, amount }) => {
      const meta = info.get(contract);
      return meta ? [{ token: contract, ...meta, amountRaw: amount.toString() }] : [];
    });
    return [...native, ...tokens];
  }

  async function historyPage(address: string, chain: Chain, cursor: string | null) {
    requireKey();
    const latestBlock = async () =>
      hexToBigInt(await call<unknown>(chain, 'eth_blockNumber', [], rpcLimiter), 'block number');

    let position: Position;
    if (cursor === null) {
      position = { head: await latestBlock(), out: 0n, in: 0n };
    } else {
      position = parsePosition(cursor);
      // The last run is complete: read a new head, and a new run starts from where the last one stopped.
      if (finished(position)) {
        const latest = await latestBlock();
        if (latest > position.head) position = { ...position, head: latest };
        if (finished(position)) return { transfers: [], cursor: cursorOf(position), done: true };
      }
    }

    const stream = position.out <= position.head ? 'out' : 'in';
    const fromBlock = position[stream];
    const result = await call<TransfersResult>(
      chain,
      'alchemy_getAssetTransfers',
      [
        {
          fromBlock: toHex(fromBlock),
          toBlock: toHex(position.head),
          [stream === 'out' ? 'fromAddress' : 'toAddress']: address,
          category: ['external', 'internal', 'erc20'],
          excludeZeroValue: true,
          withMetadata: true,
          order: 'asc',
          maxCount: HISTORY_PAGE_SIZE,
        },
      ],
      transfersLimiter,
    );
    if (!Array.isArray(result.transfers) || !result.transfers.every(isTransfer)) {
      throw new ProviderError('Alchemy sent a reply without readable transfers.');
    }

    // A page key lasts ten minutes, so the next call restarts from the last block seen. The rows of that block come
    // again and are dropped as duplicates when stored.
    let next = position.head + 1n;
    if (result.pageKey) {
      const last = result.transfers.at(-1);
      next = last ? hexToBigInt(last.blockNum, 'block number') : fromBlock;
      if (next <= fromBlock) throw new ProviderError('Alchemy sent a full page that doesn’t get past its first block.');
    }
    position = { ...position, [stream]: next };

    const unknownDecimals = result.transfers.flatMap(({ category, rawContract }) =>
      category === 'erc20' && decimalsOf(rawContract.decimal) === undefined && rawContract.address
        ? [rawContract.address.toLowerCase()]
        : [],
    );
    const decimalsByToken = new Map(
      [...(await tokenInfo(chain, unknownDecimals))].map(([token, { decimals }]) => [token, decimals]),
    );
    return {
      transfers: evmLedger(result.transfers, address, chain, decimalsByToken),
      cursor: cursorOf(position),
      done: finished(position),
    };
  }

  return { holdings, historyPage };
}
