import type { Chain } from '@magnetary/shared';
import { NATIVE_SYMBOL, NATIVE_TOKEN } from '@magnetary/shared';
import { fetchJson, type Limiter } from './http';
import { MissingKeyError, ProviderError, type ChainProvider, type ChainTransfer, type Holding } from './types';

const MISSING_KEY = 'Add ALCHEMY_API_KEY to .env to sync Solana wallets.';
const SOL_DECIMALS = 9;
const HISTORY_PAGE_SIZE = 100;

const INTEGER_FIELDS = /("(?:balance|lamports|value)"\s*:\s*)(-?\d+)(?![\d.eE])/g;
const BALANCE_ARRAYS = /("(?:preBalances|postBalances)"\s*:\s*)\[([^\]]*)\]/g;

/**
 * `JSON.parse` for a Solana RPC reply, with the integers that can pass 2^53 (token `balance`, `lamports`, `getBalance`'s
 * `value`, and the lamport balance arrays of a transaction) quoted first so they keep every digit.
 */
export function solanaParse(text: string): unknown {
  return JSON.parse(
    text
      .replace(INTEGER_FIELDS, '$1"$2"')
      .replace(
        BALANCE_ARRAYS,
        (_, head: string, items: string) => `${head}[${items.replace(/-?\d+(?![\d.eE])/g, '"$&"')}]`,
      ),
  );
}

const UNREADABLE = 'Alchemy sent a Solana reply this app can’t read.';
const MAX_DECIMALS = 255;

/** A provider integer as a bigint: a digit string, or a safe integer. Anything else is not usable. */
function integerOf(value: unknown): bigint | null {
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  return null;
}

const isDecimals = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_DECIMALS;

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
export function solanaLedger(tx: SolanaTx | null, address: string): ChainTransfer[] {
  // A transaction this app can't read is skipped, not allowed to stop the whole history.
  const meta = tx?.meta;
  const txId = tx?.transaction?.signatures?.[0];
  const keys = tx?.transaction?.message?.accountKeys;
  if (!tx || !meta || meta.err != null || tx.blockTime === null || typeof txId !== 'string' || !Array.isArray(keys)) {
    return [];
  }
  const at = new Date(tx.blockTime * 1000).toISOString();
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

  const index = keys.findIndex((key) => key?.pubkey === address);
  let nativeDelta = 0n;
  if (index >= 0) {
    const pre = integerOf(meta.preBalances?.[index]);
    const post = integerOf(meta.postBalances?.[index]);
    const fee = index === 0 ? integerOf(meta.fee) : 0n;
    if (pre !== null && post !== null && fee !== null) nativeDelta = post - pre + fee;
  }

  const tokens = new Map<string, { delta: bigint; decimals: number }>();
  const add = (balances: (TokenBalance | null)[] | undefined, sign: 1n | -1n) => {
    for (const balance of balances ?? []) {
      if (balance?.owner !== address || typeof balance.mint !== 'string') continue;
      const amount = integerOf(balance.uiTokenAmount?.amount);
      const decimals = balance.uiTokenAmount?.decimals;
      if (amount === null || !isDecimals(decimals)) continue;
      const known = tokens.get(balance.mint) ?? { delta: 0n, decimals };
      known.delta += sign * amount;
      tokens.set(balance.mint, known);
    }
  };
  add(meta.postTokenBalances, 1n);
  add(meta.preTokenBalances, -1n);

  return [
    ...entry(NATIVE_TOKEN, NATIVE_SYMBOL.solana, SOL_DECIMALS, nativeDelta),
    ...[...tokens].flatMap(([mint, { delta, decimals }]) => entry(mint, '', decimals, delta)),
  ];
}

/** The two programs that own token accounts: SPL Token and Token-2022. */
const TOKEN_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];

type TokenAccount = {
  account?: {
    data?: { parsed?: { info?: { mint?: unknown; tokenAmount?: { amount?: unknown; decimals?: unknown } } } };
  };
} | null;
type TokenAccountsResult = { value?: TokenAccount[] };
type HistoryResult = { data?: (SolanaTx | null)[]; paginationToken?: string | null };

/** A token account's mint, raw amount and decimals, or null when it can't be read. */
function tokenAccountOf(entry: TokenAccount): { mint: string; amount: bigint; decimals: number } | null {
  const info = entry?.account?.data?.parsed?.info;
  const amount = typeof info?.tokenAmount?.amount === 'string' ? integerOf(info.tokenAmount.amount) : null;
  const decimals = info?.tokenAmount?.decimals;
  if (typeof info?.mint !== 'string' || amount === null || !isDecimals(decimals)) return null;
  return { mint: info.mint, amount, decimals };
}

export type SolanaProviderDeps = {
  fetchImpl: typeof fetch;
  /** Alchemy's Solana endpoint without the key: `https://solana-mainnet.g.alchemy.com/v2`. */
  rpcUrl: string;
  apiKey: string | null;
  /** Spaces the RPC calls. */
  rpcLimiter: Limiter;
  /** Symbols for token mints (from the price service); a mint it doesn't know is left out and shows by its address. */
  symbols?: (mints: string[]) => Promise<Map<string, string>>;
};

export function createSolanaProvider({
  fetchImpl,
  rpcUrl,
  apiKey,
  rpcLimiter,
  symbols,
}: SolanaProviderDeps): ChainProvider {
  const requireKey = (): string => {
    if (apiKey === null) throw new MissingKeyError(MISSING_KEY);
    return apiKey;
  };

  async function call<T>(method: string, params: unknown, limiter: Limiter): Promise<T> {
    const key = requireKey();
    const body = (await fetchJson(
      fetchImpl,
      `${rpcUrl}/${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      },
      { limiter, parse: solanaParse },
    )) as { result?: T; error?: { message?: string } };
    if (body.error) {
      const reason = String(body.error.message ?? 'no reason given')
        .split(key)
        .join('…');
      throw new ProviderError(`Alchemy refused the Solana request: ${reason}`);
    }
    if (body.result == null) throw new ProviderError('Alchemy sent a Solana reply without a result.');
    return body.result;
  }

  async function holdings(address: string, _chain: Chain): Promise<Holding[]> {
    const lamports = integerOf((await call<{ value?: unknown }>('getBalance', [address], rpcLimiter)).value);
    if (lamports === null) throw new ProviderError(UNREADABLE);

    // A wallet can hold one mint in several accounts, so amounts add up by mint.
    const byMint = new Map<string, { amount: bigint; decimals: number }>();
    for (const programId of TOKEN_PROGRAMS) {
      const result = await call<TokenAccountsResult>(
        'getTokenAccountsByOwner',
        [address, { programId }, { encoding: 'jsonParsed' }],
        rpcLimiter,
      );
      if (!Array.isArray(result.value)) throw new ProviderError(UNREADABLE);
      for (const entry of result.value) {
        const account = tokenAccountOf(entry);
        if (!account || account.amount === 0n) continue;
        const known = byMint.get(account.mint);
        byMint.set(account.mint, { amount: (known?.amount ?? 0n) + account.amount, decimals: account.decimals });
      }
    }
    const names = byMint.size > 0 && symbols ? await symbols([...byMint.keys()]) : new Map<string, string>();

    const sol: Holding[] =
      lamports === 0n
        ? []
        : [
            {
              token: NATIVE_TOKEN,
              symbol: NATIVE_SYMBOL.solana,
              name: 'Solana',
              decimals: SOL_DECIMALS,
              amountRaw: lamports.toString(),
            },
          ];
    const tokens: Holding[] = [...byMint].map(([mint, { amount, decimals }]) => ({
      token: mint,
      symbol: names.get(mint) ?? '',
      name: '',
      decimals,
      amountRaw: amount.toString(),
    }));
    return [...sol, ...tokens];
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
    if (!Array.isArray(data)) throw new ProviderError(UNREADABLE);
    const transfers = data.flatMap((tx) => solanaLedger(tx, address));
    if (paginationToken) return { transfers, cursor: `page:${paginationToken}`, done: false };
    const slot = data.at(-1)?.slot;
    return { transfers, cursor: Number.isSafeInteger(slot) ? `slot:${slot}` : cursor, done: true };
  }

  return { holdings, historyPage };
}
