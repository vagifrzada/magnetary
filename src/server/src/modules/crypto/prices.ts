import type { Chain } from '@magnetary/shared';
import { NATIVE_TOKEN } from '@magnetary/shared';
import { fetchJson, type Limiter } from './http';

/** DefiLlama's name for each chain in a coin id. */
const PRICE_PREFIX: Record<Chain, string> = { solana: 'solana', ethereum: 'ethereum' };

const EVM_NATIVE_ADDRESS = '0x0000000000000000000000000000000000000000';
const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112';

/** The DefiLlama coin id of a token. A chain's own coin is priced as its wrapped or zero-address form. */
export function priceId(chain: Chain, token: string): string {
  if (token === NATIVE_TOKEN)
    return `${PRICE_PREFIX[chain]}:${chain === 'solana' ? WRAPPED_SOL_MINT : EVM_NATIVE_ADDRESS}`;
  return `${PRICE_PREFIX[chain]}:${token}`;
}

/** Most ids in one `/prices/current` call; the free host rejects URLs over 9,000 characters. */
const CURRENT_CHUNK = 100;
/** Longest `/batchHistorical` URL it will build, below the free host's 9,000. */
const MAX_URL_LENGTH = 8000;
/** How far from the asked moment a historical point may be. */
const MAX_POINT_DISTANCE_SECONDS = 6 * 3600;
/** A quote below this is not trusted. */
const MIN_CONFIDENCE = 0.9;

type Quote = { price?: unknown; confidence?: unknown };
type HistoricalPoint = Quote & { timestamp?: unknown };

const isTrusted = (quote: Quote): quote is { price: number; confidence?: number } =>
  typeof quote.price === 'number' &&
  Number.isFinite(quote.price) &&
  quote.price > 0 &&
  !(typeof quote.confidence === 'number' && quote.confidence < MIN_CONFIDENCE);

export type PriceClient = {
  /** USD prices now, keyed by id. An unknown or low-confidence id has no entry. */
  current(ids: string[]): Promise<Map<string, number>>;
  /** USD prices at each `at` (an ISO timestamp), keyed by `${id}@${at}`. A missing, distant or low-confidence point has no entry. */
  historical(requests: { id: string; at: string }[]): Promise<Map<string, number>>;
};

export function createPriceClient(fetchImpl: typeof fetch, baseUrl: string, limiter: Limiter): PriceClient {
  const get = (url: string) =>
    fetchJson(fetchImpl, url, {}, { limiter }) as Promise<{ coins?: Record<string, unknown> }>;

  return {
    async current(ids) {
      const unique = [...new Set(ids)];
      const prices = new Map<string, number>();
      for (let start = 0; start < unique.length; start += CURRENT_CHUNK) {
        const chunk = unique.slice(start, start + CURRENT_CHUNK);
        const { coins = {} } = await get(`${baseUrl}/prices/current/${chunk.join(',')}`);
        for (const id of chunk) {
          const quote = coins[id] as Quote | undefined;
          if (quote && isTrusted(quote)) prices.set(id, quote.price);
        }
      }
      return prices;
    },

    async historical(requests) {
      const stampsById = new Map<string, Set<number>>();
      for (const { id, at } of requests) {
        const stamps = stampsById.get(id) ?? new Set<number>();
        stamps.add(Math.floor(Date.parse(at) / 1000));
        stampsById.set(id, stamps);
      }

      const urlFor = (coins: Record<string, number[]>) =>
        `${baseUrl}/batchHistorical?coins=${encodeURIComponent(JSON.stringify(coins))}`;
      const batches: Record<string, number[]>[] = [];
      let batch: Record<string, number[]> = {};
      for (const [id, stamps] of stampsById) {
        for (const stamp of stamps) {
          const grown = { ...batch, [id]: [...(batch[id] ?? []), stamp] };
          if (urlFor(grown).length > MAX_URL_LENGTH && Object.keys(batch).length > 0) {
            batches.push(batch);
            batch = { [id]: [stamp] };
          } else {
            batch = grown;
          }
        }
      }
      if (Object.keys(batch).length > 0) batches.push(batch);

      const points = new Map<string, HistoricalPoint[]>();
      for (const coins of batches) {
        const answer = await get(urlFor(coins));
        for (const [id, series] of Object.entries(answer.coins ?? {})) {
          const found = (series as { prices?: HistoricalPoint[] }).prices ?? [];
          points.set(id, [...(points.get(id) ?? []), ...found]);
        }
      }

      const prices = new Map<string, number>();
      for (const { id, at } of requests) {
        const wanted = Math.floor(Date.parse(at) / 1000);
        let nearest: HistoricalPoint | null = null;
        let nearestDistance = Infinity;
        for (const point of points.get(id) ?? []) {
          if (typeof point.timestamp !== 'number') continue;
          const distance = Math.abs(point.timestamp - wanted);
          if (distance < nearestDistance) [nearest, nearestDistance] = [point, distance];
        }
        if (nearest && nearestDistance <= MAX_POINT_DISTANCE_SECONDS && isTrusted(nearest)) {
          prices.set(`${id}@${at}`, nearest.price);
        }
      }
      return prices;
    },
  };
}

/**
 * Looks up token symbols for Solana mints in DefiLlama's current prices (each quote carries the coin's symbol, in any case, so it is upper-cased), so a
 * Solana wallet needs no second provider for names. A mint DefiLlama doesn't know is left out.
 */
export function createSolanaSymbols(fetchImpl: typeof fetch, baseUrl: string, limiter: Limiter) {
  return async (mints: string[]): Promise<Map<string, string>> => {
    const symbols = new Map<string, string>();
    const unique = [...new Set(mints)];
    for (let start = 0; start < unique.length; start += CURRENT_CHUNK) {
      const chunk = unique.slice(start, start + CURRENT_CHUNK);
      const ids = chunk.map((mint) => priceId('solana', mint));
      const { coins = {} } = (await fetchJson(
        fetchImpl,
        `${baseUrl}/prices/current/${ids.join(',')}`,
        {},
        { limiter },
      )) as {
        coins?: Record<string, { symbol?: unknown } | undefined>;
      };
      chunk.forEach((mint, index) => {
        const symbol = coins[ids[index]!]?.symbol;
        if (typeof symbol === 'string' && symbol.length > 0 && symbol.length <= 32 && !symbol.includes('\u0000'))
          symbols.set(mint, symbol.toUpperCase());
      });
    }
    return symbols;
  };
}
